-- ============================================
-- SecureMed: Privacy-First Medical Records Portal
-- Database Schema & Template Seed Data
-- ============================================

-- Roles Table
CREATE TABLE Roles (
    id SERIAL PRIMARY KEY,
    role_name VARCHAR(50) UNIQUE NOT NULL -- 'Patient', 'Doctor', 'Specialist', 'Admin'
);

-- Seed allowed roles
INSERT INTO Roles (role_name) VALUES ('Patient'), ('Doctor'), ('Specialist'), ('Admin');

-- Users Table
CREATE TABLE Users (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role_id INT REFERENCES Roles(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Medical Records Table
CREATE TABLE MedicalRecords (
    id SERIAL PRIMARY KEY,
    patient_id INT REFERENCES Users(id),
    doctor_id INT REFERENCES Users(id),
    diagnosis TEXT,
    notes TEXT,
    prescription TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Appointments Table
CREATE TABLE Appointments (
    id SERIAL PRIMARY KEY,
    patient_id INT REFERENCES Users(id),
    doctor_id INT REFERENCES Users(id),
    appointment_date TIMESTAMP NOT NULL,
    status VARCHAR(50) DEFAULT 'Scheduled',
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Audit Logs Table
CREATE TABLE AuditLogs (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES Users(id),
    action VARCHAR(255) NOT NULL,
    target_record_id INT,
    target_patient_id INT REFERENCES Users(id),
    ip_address VARCHAR(45),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Privacy Preferences Table
CREATE TABLE PrivacyPreferences (
    patient_id INT PRIMARY KEY REFERENCES Users(id),
    share_with_specialists BOOLEAN DEFAULT FALSE,
    share_for_research BOOLEAN DEFAULT FALSE
);

-- ============================================
-- TEMPLATE SEED DATA FOR DEMO & TESTING
-- ============================================

-- Seed Template Users (Passwords: 'Password123!' and 'AdminPassword123!')
INSERT INTO Users (id, full_name, email, password_hash, role_id) VALUES
(1, 'Bob Johnson', 'bob@example.com', '$2a$10$TbTylKdjrckm3fRdGY5deOP2NC2lUuXIyIY/.gjYOjIdCr36lXqq2', 1),
(2, 'Alice Smith', 'alice@example.com', '$2a$10$TbTylKdjrckm3fRdGY5deOP2NC2lUuXIyIY/.gjYOjIdCr36lXqq2', 1),
(3, 'Dr. Smith', 'smith@securemed.org', '$2a$10$TbTylKdjrckm3fRdGY5deOP2NC2lUuXIyIY/.gjYOjIdCr36lXqq2', 2),
(4, 'Dr. Gregory House', 'house@securemed.org', '$2a$10$TbTylKdjrckm3fRdGY5deOP2NC2lUuXIyIY/.gjYOjIdCr36lXqq2', 2),
(5, 'Dr. Strange (Cardiology)', 'strange@securemed.org', '$2a$10$TbTylKdjrckm3fRdGY5deOP2NC2lUuXIyIY/.gjYOjIdCr36lXqq2', 3),
(6, 'Admin User', 'admin@securemed.org', '$2a$10$poxUfnQN3rbPp.LOG3A3fekxP6EACkRhVshTfD/CfQpUF5O7M4xVe', 4);

-- Seed Privacy Preferences
INSERT INTO PrivacyPreferences (patient_id, share_with_specialists, share_for_research) VALUES
(1, TRUE, TRUE),   -- Bob Johnson has opted IN to Specialist sharing and Research
(2, FALSE, FALSE); -- Alice Smith has Privacy by Default (OFF)

-- Seed Medical Records
INSERT INTO MedicalRecords (id, patient_id, doctor_id, diagnosis, notes, prescription) VALUES
(1, 1, 3, 'Hypertension Stage 1', 'Patient reported elevated blood pressure. Recommended low sodium diet and regular cardio.', 'Lisinopril 10mg daily'),
(2, 2, 4, 'Acute Bronchitis', 'Chest congestion and mild fever. Chest X-ray clear.', 'Amoxicillin 500mg - 3x daily for 7 days');

-- Seed Appointments
INSERT INTO Appointments (id, patient_id, doctor_id, appointment_date, status, notes) VALUES
(1, 1, 5, '2026-08-05 10:00:00', 'Scheduled', 'Routine cardiology consultation & ECG check'),
(2, 2, 4, '2026-08-10 14:30:00', 'Scheduled', 'Follow-up checkup for bronchitis');