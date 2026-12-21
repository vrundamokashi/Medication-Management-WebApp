# MEDICARE – Smart Medication Management System for Old-Age Homes
**Tagline:** Smarter Medication Management. Safer Senior Care.  
**Target Organization:** Anand Yatri Old Age Home, Belagavi, Karnataka

## Overview
MediCare is an installable Progressive Web Application (PWA) and clinical medication management platform designed for old-age homes. It streamlines resident records, doctor-prescribed medication schedules, real-time dose tracking (`GIVEN`, `PENDING`, `MISSED`, `REFUSED`), batch-wise inventory with automatic expiry quarantine, low-stock reorder request generation & admin approval workflows, prescription review reminders, digital shift handovers, bilingual English & Kannada (`ಕನ್ನಡ`) UI, voice reminders, and offline queue synchronization.

## 13-Table SQLite Database Architecture (`medicare.db`)
1. `Users` – Administrator and Caretaker accounts with salted `scrypt` password hashes.
2. `Residents` – Resident profiles, room assignments, medical conditions, allergies, and emergency contacts.
3. `Medicines` – Master medicine catalog with categories, dosage forms, and storage instructions.
4. `Prescriptions` – Doctor-prescribed dosages, routes, frequencies, scheduled timings, and review dates.
5. `MedicationSchedules` – Daily slot-organized (`Morning`, `Afternoon`, `Evening`, `Night`) dose tasks.
6. `MedicationLogs` – Timestamped administration logs with caretaker attribution and `client_sync_id` deduplication.
7. `Inventory` – Real-time usable stock quantities (automatically excluding expired batches) and minimum thresholds.
8. `MedicineBatches` – Batch numbers, expiry dates, and supplier details.
9. `ReorderRequests` – Automatically generated low-stock reorder requests with Admin approval, ordering, and delivery receipt workflows.
10. `PrescriptionReviews` – Automated monitoring of prescription review dates and course end dates.
11. `ShiftHandovers` – Digital shift handover records with shift metrics, resident observations, and follow-up instructions.
12. `Notifications` – Role-targeted in-app alert center (`critical`, `warning`, `info`, `completed`).
13. `AuditLogs` – Immutable audit trail of clinical and administrative actions.

## Running Locally

### Option A: Node.js + SQLite Full-Stack Server (Port 3000)
```bash
npm install
npm run dev
# Open http://localhost:3000
```

### Option B: Python Flask + SQLite Server (Port 5000)
```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
npm run build
python3 app.py
# Open http://localhost:5000
```

## Demo Credentials
- **Administrator**: `admin@anandyatri.org` / `admin123` (Dr. Vishwanath Kulkarni)
- **Caretaker (Morning Shift)**: `rekha@anandyatri.org` / `care123` (Sister Rekha Patil)
- **Caretaker (Evening Shift)**: `suresh@anandyatri.org` / `care123` (Suresh Deshpande)
