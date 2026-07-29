# SecureMed: User Guide & System Manual

Welcome to **SecureMed**, a state-of-the-art, Privacy-First Medical Records Portal. SecureMed is engineered around privacy-by-design principles, end-to-end access transparency, Role-Based Access Control (RBAC), and user data sovereignty.

---

## 🚀 Quick Start Guide

### 1. Launching the Server
To start the backend server, run the following in your terminal at the project root directory:
```powershell
npm start
```
The server will start on **`http://localhost:3000`**.

> **Note on Database:** SecureMed connects automatically to a local PostgreSQL instance if available. If no PostgreSQL server is running, SecureMed transparently switches to an embedded **In-Memory Database** pre-seeded with all schema tables and demo accounts.

### 2. Accessing the Portal
Open your browser and navigate to:
👉 **[http://localhost:3000](http://localhost:3000)**

---

## 🔑 Pre-Seeded Demo Accounts

SecureMed comes pre-populated with ready-to-use template accounts for every system role:

| Role | Name | Email | Password | Pre-seeded State |
|---|---|---|---|---|
| **Patient** | **Bob Johnson** | `bob@example.com` | `Password123!` | • **Specialist Consent:** ON <br>• **Research Consent:** ON <br>• Active Medical Record & Appointment |
| **Patient** | **Alice Smith** | `alice@example.com` | `Password123!` | • **Specialist Consent:** OFF <br>• **Research Consent:** OFF <br>• Active Medical Record & Appointment |
| **Doctor** | **Dr. Smith** | `smith@securemed.org` | `Password123!` | • Primary care doctor for Bob Johnson |
| **Doctor** | **Dr. Gregory House** | `house@securemed.org` | `Password123!` | • Primary care doctor for Alice Smith |
| **Specialist** | **Dr. Strange** | `strange@securemed.org` | `Password123!` | • Specialist (Cardiology) <br>• Assigned consultation with Bob Johnson |
| **Admin** | **Admin User** | `admin@securemed.org` | `AdminPassword123!` | • System Administrator |

---

## 📖 Role-Based User Manual

### 1. 👤 Patient Guide (`/patient.html`)

As a Patient, you have complete control over your health records and privacy settings.

#### Features & Usage:
- **Medical History & Prescriptions**: View all diagnoses, clinical notes, and medication prescriptions issued by your doctors.
- **Book an Appointment**:
  1. Scroll to the **Book an Appointment** card.
  2. Select a **Doctor** or **Specialist** from the dropdown menu.
  3. Pick an appointment date and time (`datetime-local`).
  4. Enter your symptoms or clinical reason for the visit.
  5. Click **Schedule Appointment**.
- **Privacy Settings (Data Sovereignty)**:
  - **Share with Specialists**: When turned **ON**, specialist doctors across the system can view your medical history. When **OFF** (default), specialists are blocked from accessing your records.
  - **Share for Research**: When turned **ON**, your medical records are included in anonymized research dataset exports. When **OFF** (default), your data is completely excluded.
- **Access Transparency Log**: View a real-time audit log showing exactly who accessed your medical records and when.
- **Export Personal Data**: Click **⬇ Download JSON** to download a machine-readable JSON backup of your complete medical history.

---

### 2. 🩺 Doctor Guide (`/doctor.html`)

Primary care doctors manage patient medical histories, clinical notes, and prescriptions.

#### Features & Usage:
- **Assigned Patients Table**: View all patients currently assigned to your care.
- **Add Medical Note**:
  1. Select a patient from the **Patient** dropdown.
  2. Enter a diagnosis (e.g. *Hypertension Stage 1*).
  3. Enter clinical notes.
  4. Click **Save Medical Note**.
- **Issue Prescription**:
  1. Select a patient.
  2. Enter reason/diagnosis and prescription details (medication name, dosage, frequency).
  3. Click **Issue Prescription**.
- **Upcoming Appointments**: View scheduled patient consultations.

---

### 3. 🔬 Specialist Guide (`/doctor.html`)

Specialists provide consulting care for patients referred to them or patients who opted into specialist data sharing.

#### Features & Usage:
- **Consenting Patient Visibility**: Patients who turn **ON** their **Share with Specialists** toggle automatically appear in your patient list marked with a green **`Specialist Consent ON`** badge.
- **Cross-Doctor Medical History**: Click **View Records** for any consenting patient to review their full medical history—including notes authored by their primary care physicians.
- **Privacy Enforcement**: Attempting to query records for patients who have not enabled specialist sharing will trigger an automatic **HTTP 403 Privacy Policy Violation**.

---

### 4. 🔑 Administrator Guide (`/admin.html`)

Administrators manage user accounts, assign roles, and audit system activity.

#### Features & Usage:
- **User Management**:
  - View all registered users, their roles, and account creation dates.
  - **Create User**: Click **+ Add User** to register a new Patient, Doctor, Specialist, or Admin.
  - **Change Role**: Modify user roles to enforce the Principle of Least Privilege.
  - **Delete User**: Remove user accounts.
- **Data Masking Guarantee**: Administrators can view system record counts, but sensitive medical diagnoses, notes, and prescriptions are automatically **Hidden / Masked** to prevent unauthorized administrative data viewing.
- **Audit Logs**: Inspect complete activity logs (login attempts, record views, privacy setting updates, and role changes) with IP address tracking.
- **Export Anonymized Research Dataset**:
  1. Click **🔬 Export Research Dataset** at the top right of the dashboard.
  2. Downloads an anonymized JSON file (`anonymized_research_dataset.json`).
  3. **Privacy Rule**: Excludes all patients who kept *Share for Research* OFF, and strips all PII (names, emails, user IDs) for consenting patients.

---

## 🔒 Security Architecture Highlights

1. **JWT Authentication**: Secure 8-hour JSON Web Tokens attached via HTTP `Authorization: Bearer <token>` headers.
2. **Role-Based Access Control (RBAC)**: Strict server-side route guards ensuring users can only access resources matching their role (`Patient`, `Doctor`, `Specialist`, `Admin`).
3. **Privacy by Default**: All consent toggles default to `FALSE` upon registration.
4. **Data Masking**: Admins are restricted from viewing unmasked clinical notes.
5. **Access Transparency**: Patients receive real-time logs of every healthcare provider accessing their records.
