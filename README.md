# SecureMed: A Privacy-First Medical Records Portal

## Project Access
* **Source Code Repository (GitHub):** [https://github.com/eamontryan/DIGT3206---SecureMed](https://github.com/eamontryan/DIGT3206---SecureMed)
* **Complete User Guide:** See [USER_GUIDE.md](USER_GUIDE.md) for full system features and role manuals.

---

## 🛠️ Setup & Running Instructions

1. **Install Dependencies**:
   ```powershell
   npm install
   ```

2. **Environment File**:
   Copy `.env.example` to `.env` (or use default values):
   ```env
   JWT_SECRET=securemed_secret_jwt_key_2026
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=securemed
   DB_USER=postgres
   DB_PASSWORD=postgres
   PORT=3000
   ```

3. **Database Setup**:
   - SecureMed connects automatically to a local PostgreSQL instance.
   - If PostgreSQL is not active, SecureMed seamlessly runs an embedded in-memory PostgreSQL database pre-seeded with all tables and demo accounts.

4. **Launch the Application**:
   ```powershell
   npm start
   ```

5. **Open Portal**:
   Navigate to **http://localhost:3000** in your browser.

---

## 🔑 Pre-Seeded Demo Accounts

| Role | Email | Password | Description |
|---|---|---|---|
| **Patient** | `bob@example.com` | `Password123!` | Bob Johnson (Specialist & Research Consent ON) |
| **Patient** | `alice@example.com` | `Password123!` | Alice Smith (Privacy by Default OFF) |
| **Doctor** | `smith@securemed.org` | `Password123!` | Primary Care Doctor |
| **Doctor** | `house@securemed.org` | `Password123!` | Primary Care Doctor |
| **Specialist** | `strange@securemed.org` | `Password123!` | Specialist (Cardiology) |
| **Admin** | `admin@securemed.org` | `AdminPassword123!` | Administrator |