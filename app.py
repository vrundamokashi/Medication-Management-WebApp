"""
MediCare – Smart Medication Management System for Old-Age Homes
Target Organization: Anand Yatri Old Age Home, Belagavi, Karnataka
Backend: Python Flask + SQLite (13-Table Clinical Schema)
"""

import os
import sqlite3
import hashlib
from datetime import datetime, date
from flask import Flask, request, jsonify, send_from_directory

app = Flask(__name__, static_folder="dist", static_url_path="/")
DB_PATH = os.path.join(os.path.dirname(__file__), "medicare.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def hash_password(password: str, salt: str = "anandyatri_belagavi_salt") -> str:
    return hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=32,
    ).hex()


def days_between(ref_str: str, target_str: str) -> int:
    d1 = date.fromisoformat(ref_str[:10])
    d2 = date.fromisoformat(target_str[:10])
    return (d2 - d1).days


def compute_usable_stock(batches, ref_date: str):
    usable = 0
    expired = 0
    expiring_soon = 0
    for b in batches:
        qty = max(0, int(b["quantity"] or 0))
        if qty == 0:
            continue
        days = days_between(ref_date, b["expiry_date"])
        if days < 0:
            expired += qty
        else:
            usable += qty
            if days <= 30:
                expiring_soon += 1
    return usable, expired, expiring_soon


@app.route("/api/state", methods=["GET"])
def api_state():
    selected_date = request.args.get("date", "2026-11-14")
    ref_date = "2026-11-14"
    conn = get_db()
    cur = conn.cursor()

    users = [dict(r) for r in cur.execute("SELECT id, username, full_name, role, phone, shift, active FROM Users").fetchall()]
    residents = [dict(r) for r in cur.execute("""
        SELECT r.*, u.full_name as caretaker_name
        FROM Residents r LEFT JOIN Users u ON r.assigned_caretaker_id = u.id
        ORDER BY r.active DESC, r.room_number ASC
    """).fetchall()]
    medicines = [dict(r) for r in cur.execute("SELECT * FROM Medicines ORDER BY medicine_code ASC").fetchall()]
    prescriptions = [dict(r) for r in cur.execute("""
        SELECT p.*, r.full_name as resident_name, r.room_number, m.name as medicine_name, m.category as medicine_category
        FROM Prescriptions p
        JOIN Residents r ON p.resident_code = r.resident_code
        JOIN Medicines m ON p.medicine_code = m.medicine_code
        ORDER BY p.id DESC
    """).fetchall()]
    schedules = [dict(r) for r in cur.execute("""
        SELECT s.*, r.full_name as resident_name, r.room_number, r.allergies,
               m.name as medicine_name, m.category as medicine_category,
               p.dosage, p.route, p.special_instructions, p.doctor_name
        FROM MedicationSchedules s
        JOIN Residents r ON s.resident_code = r.resident_code
        JOIN Medicines m ON s.medicine_code = m.medicine_code
        JOIN Prescriptions p ON s.prescription_id = p.id
        WHERE s.scheduled_date = ?
        ORDER BY s.scheduled_time ASC
    """, (selected_date,)).fetchall()]
    batches = [dict(r) for r in cur.execute("""
        SELECT b.*, m.name as medicine_name
        FROM MedicineBatches b JOIN Medicines m ON b.medicine_code = m.medicine_code
        ORDER BY b.expiry_date ASC
    """).fetchall()]
    inventory = [dict(r) for r in cur.execute("""
        SELECT i.*, m.name as medicine_name, m.category, m.dosage_form, m.route
        FROM Inventory i JOIN Medicines m ON i.medicine_code = m.medicine_code
    """).fetchall()]
    reorders = [dict(r) for r in cur.execute("""
        SELECT rr.*, m.name as medicine_name, m.category
        FROM ReorderRequests rr JOIN Medicines m ON rr.medicine_code = m.medicine_code
        ORDER BY rr.id DESC
    """).fetchall()]
    reviews = [dict(r) for r in cur.execute("""
        SELECT pr.*, r.full_name as resident_name, r.room_number,
               m.name as medicine_name, p.dosage, p.frequency, p.special_instructions
        FROM PrescriptionReviews pr
        JOIN Residents r ON pr.resident_code = r.resident_code
        JOIN Medicines m ON pr.medicine_code = m.medicine_code
        JOIN Prescriptions p ON pr.prescription_id = p.id
    """).fetchall()]
    logs = [dict(r) for r in cur.execute("""
        SELECT l.*, r.full_name as resident_name, r.room_number, m.name as medicine_name
        FROM MedicationLogs l
        JOIN Residents r ON l.resident_code = r.resident_code
        JOIN Medicines m ON l.medicine_code = m.medicine_code
        ORDER BY l.id DESC LIMIT 100
    """).fetchall()]
    handovers = [dict(r) for r in cur.execute("SELECT * FROM ShiftHandovers ORDER BY id DESC").fetchall()]
    notifications = [dict(r) for r in cur.execute("SELECT * FROM Notifications ORDER BY id DESC LIMIT 60").fetchall()]
    audit_logs = [dict(r) for r in cur.execute("SELECT * FROM AuditLogs ORDER BY id DESC LIMIT 80").fetchall()]

    conn.close()
    return jsonify({
        "referenceDate": ref_date,
        "selectedDate": selected_date,
        "users": users,
        "residents": residents,
        "medicines": medicines,
        "prescriptions": prescriptions,
        "schedules": schedules,
        "inventory": inventory,
        "batches": batches,
        "reorders": reorders,
        "reviews": reviews,
        "logs": logs,
        "handovers": handovers,
        "notifications": notifications,
        "auditLogs": audit_logs,
    })


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_pwa(path):
    if path != "" and os.path.exists(os.path.join(app.static_folder, path)):
        return send_from_directory(app.static_folder, path)
    return send_from_directory(app.static_folder, "index.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
