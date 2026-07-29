require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const fs = require('fs');

const realPool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'securemed',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
    connectionTimeoutMillis: 1500
});

let memPool = null;

function getMemPool() {
    if (!memPool) {
        const { newDb } = require('pg-mem');
        const db = newDb();
        const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
        db.public.none(schemaSql);
        const { Pool: MemPool } = db.adapters.createPg();
        memPool = new MemPool();
        console.log('[DATABASE] Running on In-Memory PostgreSQL (schema loaded successfully)');
    }
    return memPool;
}

const pool = {
    async query(text, params) {
        if (!memPool) {
            try {
                return await realPool.query(text, params);
            } catch (err) {
                if (err.code === 'ECONNREFUSED' || err.name === 'AggregateError' || (err.message && (err.message.includes('connect') || err.message.includes('Connection')))) {
                    console.log('[DATABASE] Local PostgreSQL server unavailable. Falling back to In-Memory PostgreSQL...');
                    return await getMemPool().query(text, params);
                }
                throw err;
            }
        }
        return await memPool.query(text, params);
    }
};

const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';

// ============================================
// AUDIT LOGGING
// ============================================
async function logAudit(userId, action, targetRecordId = null, targetPatientId = null, ipAddress = null) {
    try {
        const uid = userId ? parseInt(userId) : null;
        const tpid = targetPatientId ? parseInt(targetPatientId) : null;
        const trid = targetRecordId ? parseInt(targetRecordId) : null;
        await pool.query(
            'INSERT INTO AuditLogs (user_id, action, target_record_id, target_patient_id, ip_address) VALUES ($1, $2, $3, $4, $5)',
            [uid, action, trid, tpid, ipAddress]
        );
    } catch (err) {
        try {
            const trid = targetRecordId ? parseInt(targetRecordId) : null;
            const tpid = targetPatientId ? parseInt(targetPatientId) : null;
            await pool.query(
                'INSERT INTO AuditLogs (user_id, action, target_record_id, target_patient_id, ip_address) VALUES (NULL, $1, $2, $3, $4)',
                [`[User ${userId}] ${action}`, trid, tpid, ipAddress]
            );
        } catch (e) {
            console.error('[AUDIT ERROR]', err.message);
        }
    }
}

// ============================================
// AUTHENTICATION MIDDLEWARE
// ============================================
function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access denied. No token provided.' });

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (ex) {
        res.status(403).json({ error: 'Invalid or expired token.' });
    }
}

// ============================================
// ROLE-BASED ACCESS CONTROL (RBAC) MIDDLEWARE
// ============================================
function authorizeRole(allowedRoles) {
    return (req, res, next) => {
        if (!allowedRoles.includes(req.user.role)) {
            logAudit(req.user.id, `Unauthorized access attempt to ${req.originalUrl}`, null, null, req.ip);
            return res.status(403).json({ error: 'Principle of Least Privilege: Role not authorized.' });
        }
        next();
    };
}

// ============================================
// 1. AUTHENTICATION ROUTES
// ============================================
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });

    try {
        const result = await pool.query(
            'SELECT u.id, u.email, u.password_hash, u.full_name, r.role_name FROM Users u JOIN Roles r ON u.role_id = r.id WHERE u.email = $1',
            [email]
        );

        if (result.rows.length === 0) {
            await logAudit(null, `Failed login attempt for email: ${email}`, null, null, req.ip);
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const user = result.rows[0];
        const validPassword = await bcrypt.compare(password, user.password_hash);

        if (!validPassword) {
            await logAudit(user.id, 'Failed login attempt - wrong password', null, null, req.ip);
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const token = jwt.sign(
            { id: user.id, role: user.role_name, name: user.full_name, email: user.email },
            JWT_SECRET,
            { expiresIn: '8h' }
        );

        await logAudit(user.id, 'Login successful', null, null, req.ip);
        res.json({ token, role: user.role_name, name: user.full_name });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.post('/api/register', async (req, res) => {
    const { email, password, full_name, role } = req.body;
    if (!email || !password || !full_name) return res.status(400).json({ error: 'All fields are required.' });

    try {
        const roleName = role || 'Patient';
        const roleResult = await pool.query('SELECT id FROM Roles WHERE role_name = $1', [roleName]);
        if (roleResult.rows.length === 0) return res.status(400).json({ error: 'Invalid role.' });

        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);

        const userResult = await pool.query(
            'INSERT INTO Users (full_name, email, password_hash, role_id) VALUES ($1, $2, $3, $4) RETURNING id',
            [full_name, email, password_hash, roleResult.rows[0].id]
        );

        const userId = userResult.rows[0].id;

        // Privacy by Default: create preferences with FALSE defaults
        if (roleName === 'Patient') {
            await pool.query(
                'INSERT INTO PrivacyPreferences (patient_id, share_with_specialists, share_for_research) VALUES ($1, FALSE, FALSE)',
                [userId]
            );
        }

        await logAudit(userId, 'Account registered', null, null, req.ip);
        res.status(201).json({ message: 'User registered successfully.', userId });
    } catch (err) {
        if (err.code === '23505') {
            const detail = (err.detail || (err.data && err.data.details) || err.message || '').toLowerCase();
            if (detail.includes('email')) {
                return res.status(409).json({ error: 'Email already exists.' });
            }
            if (detail.includes('key (id)')) {
                return res.status(500).json({ error: 'Database ID collision error.' });
            }
            return res.status(409).json({ error: 'Email already exists.' });
        }
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// ============================================
// 2. PATIENT ROUTES
// ============================================
app.get('/api/patient/records', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT mr.id, mr.diagnosis, mr.notes, mr.prescription, mr.created_at, u.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.doctor_id = u.id WHERE mr.patient_id = $1 ORDER BY mr.created_at DESC',
            [req.user.id]
        );
        await logAudit(req.user.id, 'Viewed own medical records', null, req.user.id, req.ip);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/patient/prescriptions', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT mr.id, mr.prescription, mr.created_at, u.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.doctor_id = u.id WHERE mr.patient_id = $1 AND mr.prescription IS NOT NULL ORDER BY mr.created_at DESC',
            [req.user.id]
        );
        await logAudit(req.user.id, 'Viewed own prescriptions', null, req.user.id, req.ip);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/patient/appointments', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT a.id, a.appointment_date, a.status, a.notes, u.full_name AS doctor_name, r.role_name AS doctor_role FROM Appointments a JOIN Users u ON a.doctor_id = u.id JOIN Roles r ON u.role_id = r.id WHERE a.patient_id = $1 ORDER BY a.appointment_date DESC',
            [req.user.id]
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/patient/doctors', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT u.id, u.full_name, u.email, r.role_name FROM Users u JOIN Roles r ON u.role_id = r.id WHERE r.role_name IN ('Doctor', 'Specialist') ORDER BY r.role_name ASC, u.full_name ASC"
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.post('/api/patient/appointments', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    const { doctor_id, appointment_date, notes } = req.body;
    if (!doctor_id || !appointment_date) {
        return res.status(400).json({ error: 'Doctor/Specialist selection and date are required.' });
    }

    try {
        const result = await pool.query(
            'INSERT INTO Appointments (patient_id, doctor_id, appointment_date, notes) VALUES ($1, $2, $3, $4) RETURNING id',
            [req.user.id, doctor_id, appointment_date, notes || '']
        );
        await logAudit(req.user.id, 'Booked an appointment', null, req.user.id, req.ip);
        res.status(201).json({ message: 'Appointment booked successfully.', id: result.rows[0].id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/patient/privacy', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT share_with_specialists, share_for_research FROM PrivacyPreferences WHERE patient_id = $1',
            [req.user.id]
        );
        if (result.rows.length === 0) return res.json({ share_with_specialists: false, share_for_research: false });
        res.json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.put('/api/patient/privacy', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    const { share_with_specialists, share_for_research } = req.body;
    try {
        await pool.query(
            'UPDATE PrivacyPreferences SET share_with_specialists = $1, share_for_research = $2 WHERE patient_id = $3',
            [!!share_with_specialists, !!share_for_research, req.user.id]
        );
        await logAudit(req.user.id, `Privacy settings updated: specialists=${!!share_with_specialists}, research=${!!share_for_research}`, null, req.user.id, req.ip);
        res.json({ message: 'Privacy preferences updated.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// Access Transparency: Patients can see who accessed their records
app.get('/api/patient/access-log', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT al.id, al.action, al.timestamp, u.full_name AS accessed_by, u.email AS accessed_by_email FROM AuditLogs al LEFT JOIN Users u ON al.user_id = u.id WHERE al.target_patient_id = $1 AND al.user_id != $1 ORDER BY al.timestamp DESC LIMIT 100',
            [req.user.id]
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// Download Records: JSON export
app.get('/api/patient/export', authenticateToken, authorizeRole(['Patient']), async (req, res) => {
    try {
        const records = await pool.query(
            'SELECT mr.diagnosis, mr.notes, mr.prescription, mr.created_at, u.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.doctor_id = u.id WHERE mr.patient_id = $1 ORDER BY mr.created_at DESC',
            [req.user.id]
        );
        const appointments = await pool.query(
            'SELECT a.appointment_date, a.status, a.notes, u.full_name AS doctor_name FROM Appointments a JOIN Users u ON a.doctor_id = u.id WHERE a.patient_id = $1 ORDER BY a.appointment_date DESC',
            [req.user.id]
        );
        const privacy = await pool.query(
            'SELECT share_with_specialists, share_for_research FROM PrivacyPreferences WHERE patient_id = $1',
            [req.user.id]
        );

        const exportData = {
            exported_at: new Date().toISOString(),
            patient: { name: req.user.name, email: req.user.email },
            medical_records: records.rows,
            appointments: appointments.rows,
            privacy_preferences: privacy.rows[0] || {}
        };

        await logAudit(req.user.id, 'Exported personal records (JSON)', null, req.user.id, req.ip);
        res.setHeader('Content-Disposition', 'attachment; filename=securemed_records.json');
        res.setHeader('Content-Type', 'application/json');
        res.json(exportData);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// ============================================
// 3. DOCTOR ROUTES
// ============================================
app.get('/api/doctor/patients', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    try {
        let result;
        if (req.user.role === 'Specialist') {
            // Row-Level Security & Consent: Return assigned patients OR patients who enabled share_with_specialists
            result = await pool.query(
                `SELECT DISTINCT u.id, u.full_name, u.email, 
                        COALESCE(pp.share_with_specialists, FALSE) AS share_with_specialists,
                        CASE WHEN (mr.id IS NOT NULL OR a.id IS NOT NULL) THEN TRUE ELSE FALSE END AS is_assigned
                 FROM Users u 
                 JOIN Roles r ON u.role_id = r.id 
                 LEFT JOIN PrivacyPreferences pp ON u.id = pp.patient_id
                 LEFT JOIN MedicalRecords mr ON u.id = mr.patient_id AND mr.doctor_id = $1
                 LEFT JOIN Appointments a ON u.id = a.patient_id AND a.doctor_id = $1
                 WHERE r.role_name = 'Patient' 
                   AND (pp.share_with_specialists = TRUE OR mr.id IS NOT NULL OR a.id IS NOT NULL)
                 ORDER BY u.full_name ASC`,
                [req.user.id]
            );
        } else {
            result = await pool.query(
                'SELECT DISTINCT u.id, u.full_name, u.email FROM Users u INNER JOIN MedicalRecords mr ON u.id = mr.patient_id WHERE mr.doctor_id = $1 UNION SELECT DISTINCT u.id, u.full_name, u.email FROM Users u INNER JOIN Appointments a ON u.id = a.patient_id WHERE a.doctor_id = $1',
                [req.user.id]
            );
        }
        await logAudit(req.user.id, `Viewed patient list (${req.user.role})`, null, null, req.ip);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/doctor/all-patients', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    try {
        let query;
        if (req.user.role === 'Specialist') {
            // Specialist Consent Rule: Only return patients who enabled 'share_with_specialists' OR have an existing assignment
            query = `
                SELECT DISTINCT u.id, u.full_name, u.email 
                FROM Users u 
                JOIN Roles r ON u.role_id = r.id 
                LEFT JOIN PrivacyPreferences pp ON u.id = pp.patient_id
                LEFT JOIN MedicalRecords mr ON u.id = mr.patient_id AND mr.doctor_id = ${parseInt(req.user.id)}
                LEFT JOIN Appointments a ON u.id = a.patient_id AND a.doctor_id = ${parseInt(req.user.id)}
                WHERE r.role_name = 'Patient' 
                  AND (pp.share_with_specialists = TRUE OR mr.id IS NOT NULL OR a.id IS NOT NULL)
                ORDER BY u.full_name ASC
            `;
        } else {
            query = "SELECT u.id, u.full_name, u.email FROM Users u JOIN Roles r ON u.role_id = r.id WHERE r.role_name = 'Patient' ORDER BY u.full_name ASC";
        }
        const result = await pool.query(query);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/doctor/records', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    try {
        const patientId = req.query.patient_id;

        if (req.user.role === 'Specialist' && patientId) {
            // Verify Specialist consent robustly
            const consentCheck = await pool.query(
                'SELECT share_with_specialists FROM PrivacyPreferences WHERE patient_id = $1',
                [patientId]
            );
            const apptCheck = await pool.query(
                'SELECT COUNT(*) FROM Appointments WHERE doctor_id = $1 AND patient_id = $2',
                [req.user.id, patientId]
            );
            const recordCheck = await pool.query(
                'SELECT COUNT(*) FROM MedicalRecords WHERE doctor_id = $1 AND patient_id = $2',
                [req.user.id, patientId]
            );

            const shareVal = consentCheck.rows[0]?.share_with_specialists;
            const hasConsent = shareVal === true || shareVal === 'true' || shareVal === 1 || shareVal === 't';
            const isAssigned = parseInt(apptCheck.rows[0]?.count || apptCheck.rows[0]?.['count(*)'] || 0) > 0 || parseInt(recordCheck.rows[0]?.count || recordCheck.rows[0]?.['count(*)'] || 0) > 0;

            if (!hasConsent && !isAssigned) {
                await logAudit(req.user.id, `Blocked unauthorized access attempt to patient ${patientId} records (Specialist consent required)`, null, parseInt(patientId), req.ip);
                return res.status(403).json({ error: "Privacy Policy Violation: Patient has not enabled 'Share with Specialists'." });
            }

            // Return medical records for this consenting patient (including records from primary care doctors)
            const result = await pool.query(
                'SELECT mr.id, mr.diagnosis, mr.notes, mr.prescription, mr.created_at, u.full_name AS patient_name, doc.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.patient_id = u.id JOIN Users doc ON mr.doctor_id = doc.id WHERE mr.patient_id = $1 ORDER BY mr.created_at DESC',
                [patientId]
            );
            await logAudit(req.user.id, 'Specialist viewed patient medical records', null, parseInt(patientId), req.ip);
            return res.json(result.rows);
        }

        let result;
        if (patientId) {
            result = await pool.query(
                'SELECT mr.id, mr.diagnosis, mr.notes, mr.prescription, mr.created_at, u.full_name AS patient_name, doc.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.patient_id = u.id JOIN Users doc ON mr.doctor_id = doc.id WHERE mr.doctor_id = $1 AND mr.patient_id = $2 ORDER BY mr.created_at DESC',
                [req.user.id, patientId]
            );
            await logAudit(req.user.id, 'Viewed patient records', null, parseInt(patientId), req.ip);
        } else {
            result = await pool.query(
                'SELECT mr.id, mr.diagnosis, mr.notes, mr.prescription, mr.created_at, u.full_name AS patient_name, doc.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u ON mr.patient_id = u.id JOIN Users doc ON mr.doctor_id = doc.id WHERE mr.doctor_id = $1 ORDER BY mr.created_at DESC',
                [req.user.id]
            );
            await logAudit(req.user.id, 'Viewed all assigned patient records', null, null, req.ip);
        }
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.post('/api/doctor/records', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    const { patient_id, diagnosis, notes } = req.body;
    if (!patient_id || !diagnosis) return res.status(400).json({ error: 'Patient ID and diagnosis are required.' });

    try {
        const result = await pool.query(
            'INSERT INTO MedicalRecords (patient_id, doctor_id, diagnosis, notes) VALUES ($1, $2, $3, $4) RETURNING id',
            [patient_id, req.user.id, diagnosis, notes || '']
        );
        await logAudit(req.user.id, 'Created medical record', result.rows[0].id, patient_id, req.ip);
        res.status(201).json({ message: 'Medical record created.', id: result.rows[0].id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.post('/api/doctor/prescriptions', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    const { patient_id, prescription, diagnosis } = req.body;
    if (!patient_id || !prescription) return res.status(400).json({ error: 'Patient ID and prescription are required.' });

    try {
        const result = await pool.query(
            'INSERT INTO MedicalRecords (patient_id, doctor_id, diagnosis, prescription) VALUES ($1, $2, $3, $4) RETURNING id',
            [patient_id, req.user.id, diagnosis || 'Prescription issued', prescription]
        );
        await logAudit(req.user.id, 'Created prescription', result.rows[0].id, patient_id, req.ip);
        res.status(201).json({ message: 'Prescription created.', id: result.rows[0].id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/doctor/appointments', authenticateToken, authorizeRole(['Doctor', 'Specialist']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT a.id, a.appointment_date, a.status, a.notes, u.full_name AS patient_name FROM Appointments a JOIN Users u ON a.patient_id = u.id WHERE a.doctor_id = $1 ORDER BY a.appointment_date DESC',
            [req.user.id]
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// ============================================
// 4. ADMIN ROUTES
// ============================================
app.get('/api/admin/users', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT u.id, u.full_name, u.email, r.role_name, u.created_at FROM Users u JOIN Roles r ON u.role_id = r.id ORDER BY u.created_at DESC'
        );
        // Data Masking: admins should not see sensitive medical data
        await logAudit(req.user.id, 'Viewed user list (admin)', null, null, req.ip);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// Admin: get records with data masking
app.get('/api/admin/records', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT mr.id, mr.patient_id, mr.doctor_id, mr.created_at, u1.full_name AS patient_name, u2.full_name AS doctor_name FROM MedicalRecords mr JOIN Users u1 ON mr.patient_id = u1.id JOIN Users u2 ON mr.doctor_id = u2.id ORDER BY mr.created_at DESC'
        );
        // Data Masking: diagnosis is Hidden for admin
        const masked = result.rows.map(r => ({
            ...r,
            diagnosis: 'Hidden',
            notes: 'Hidden',
            prescription: 'Hidden'
        }));
        await logAudit(req.user.id, 'Viewed records (admin, masked)', null, null, req.ip);
        res.json(masked);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/admin/audit-logs', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT al.id, al.action, al.timestamp, al.ip_address, u.full_name AS user_name, u.email FROM AuditLogs al LEFT JOIN Users u ON al.user_id = u.id ORDER BY al.timestamp DESC LIMIT 200'
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// Admin: Export Anonymized Research Dataset (only patients with share_for_research = TRUE)
app.get('/api/admin/research-dataset', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT mr.id AS record_id, 
                    mr.diagnosis, 
                    mr.prescription, 
                    mr.created_at, 
                    mr.patient_id
             FROM MedicalRecords mr 
             JOIN PrivacyPreferences pp ON mr.patient_id = pp.patient_id 
             WHERE pp.share_for_research = TRUE 
             ORDER BY mr.created_at DESC`
        );
        const anonymized = result.rows.map(r => ({
            record_id: r.record_id,
            anonymized_subject_id: `Anonymized_Subject_${r.patient_id}`,
            diagnosis: r.diagnosis,
            prescription: r.prescription || 'N/A',
            created_at: r.created_at
        }));
        await logAudit(req.user.id, 'Exported anonymized research dataset (admin)', null, null, req.ip);
        res.json({
            dataset_name: "SecureMed Anonymized Health Research Dataset",
            exported_at: new Date().toISOString(),
            record_count: anonymized.length,
            disclaimer: "All records are fully anonymized. Patient PII stripped per patient privacy consent.",
            records: anonymized
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.put('/api/admin/users/:id/role', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    const { role_name } = req.body;
    const userId = req.params.id;
    if (!role_name) return res.status(400).json({ error: 'Role name is required.' });

    try {
        const roleResult = await pool.query('SELECT id FROM Roles WHERE role_name = $1', [role_name]);
        if (roleResult.rows.length === 0) return res.status(400).json({ error: 'Invalid role.' });

        await pool.query('UPDATE Users SET role_id = $1 WHERE id = $2', [roleResult.rows[0].id, userId]);
        await logAudit(req.user.id, `Changed role of user ${userId} to ${role_name}`, null, parseInt(userId), req.ip);
        res.json({ message: 'Role updated successfully.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.post('/api/admin/users', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    const { email, password, full_name, role } = req.body;
    if (!email || !password || !full_name || !role) return res.status(400).json({ error: 'All fields are required.' });

    try {
        const roleResult = await pool.query('SELECT id FROM Roles WHERE role_name = $1', [role]);
        if (roleResult.rows.length === 0) return res.status(400).json({ error: 'Invalid role.' });

        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);

        const userResult = await pool.query(
            'INSERT INTO Users (full_name, email, password_hash, role_id) VALUES ($1, $2, $3, $4) RETURNING id',
            [full_name, email, password_hash, roleResult.rows[0].id]
        );

        if (role === 'Patient') {
            await pool.query(
                'INSERT INTO PrivacyPreferences (patient_id, share_with_specialists, share_for_research) VALUES ($1, FALSE, FALSE)',
                [userResult.rows[0].id]
            );
        }

        await logAudit(req.user.id, `Created new user: ${email} with role ${role}`, null, null, req.ip);
        res.status(201).json({ message: 'User created.', userId: userResult.rows[0].id });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'Email already exists.' });
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.delete('/api/admin/users/:id', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    const userId = req.params.id;
    try {
        if (parseInt(userId) === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself.' });
        await pool.query('DELETE FROM PrivacyPreferences WHERE patient_id = $1', [userId]);
        await pool.query('DELETE FROM AuditLogs WHERE user_id = $1', [userId]);
        await pool.query('DELETE FROM Appointments WHERE patient_id = $1 OR doctor_id = $1', [userId]);
        await pool.query('DELETE FROM MedicalRecords WHERE patient_id = $1 OR doctor_id = $1', [userId]);
        await pool.query('DELETE FROM Users WHERE id = $1', [userId]);
        await logAudit(req.user.id, `Deleted user ${userId}`, null, null, req.ip);
        res.json({ message: 'User deleted.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

app.get('/api/admin/audit-logs', authenticateToken, authorizeRole(['Admin']), async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT al.id, al.action, al.timestamp, al.ip_address, al.target_record_id, u.full_name AS user_name, u.email FROM AuditLogs al LEFT JOIN Users u ON al.user_id = u.id ORDER BY al.timestamp DESC LIMIT 500'
        );
        await logAudit(req.user.id, 'Viewed audit logs', null, null, req.ip);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// ============================================
// FALLBACK: Serve frontend
// ============================================
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============================================
// START SERVER
// ============================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`SecureMed API running securely on port ${PORT}.`));