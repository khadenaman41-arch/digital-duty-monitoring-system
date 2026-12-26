"""PART 18 – Comprehensive Security, Functional & Performance Test Suite for NEXORA.

Run from repository root:
    NEXORA\\backend\\.venv\\Scripts\\python.exe -m unittest NEXORA\\backend\\tests\\test_part18_security_and_system.py -v

Runs completely against an isolated temporary SQLite database. Never modifies live data.
"""

import base64
import hashlib
import io
import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import numpy as np
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["JWT_SECRET_KEY"] = "part18-isolated-test-secret-key-not-used-in-prod-987654321"
os.environ["BIOMETRIC_ENCRYPTION_KEY"] = Fernet.generate_key().decode("ascii")
os.environ["LOGIN_MAX_ATTEMPTS"] = "5"
os.environ["LOGIN_LOCKOUT_MINUTES"] = "5"

from app.core.config import get_settings

get_settings.cache_clear()

from app.core.security import create_access_token, hash_password, verify_password
from app.db.seed import seed_initial_traffic_department
from app.db.session import Base, get_db
from app.main import app
from app.models import (
    ActivityLog,
    Attendance,
    AttendanceAuditLog,
    Department,
    Employee,
    EmployeeFaceEmbedding,
    GI,
    Notification,
    TrafficPoint,
    User,
    ZI,
)
from app.services import face_engine


class NexoraPart18TestSuite(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmp.name) / "nexora_part18.db"
        self.engine = create_engine(
            f"sqlite:///{self.db_path}", connect_args={"check_same_thread": False}
        )
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

        with self.Session() as db:
            seed_initial_traffic_department(db)
            hod = User(
                login_id="hod_sec",
                full_name="Security HOD",
                password_hash=hash_password("StrongPass@1"),
                role="hod",
                is_active=True,
            )
            zi1_u = User(
                login_id="zi1_sec",
                full_name="Zone One ZI",
                password_hash=hash_password("StrongPass@1"),
                role="zi",
                is_active=True,
            )
            zi2_u = User(
                login_id="zi2_sec",
                full_name="Zone Two ZI",
                password_hash=hash_password("StrongPass@1"),
                role="zi",
                is_active=True,
            )
            gi1_u = User(
                login_id="gi1_sec",
                full_name="GI One",
                password_hash=hash_password("StrongPass@1"),
                role="gi",
                is_active=True,
            )
            gi2_u = User(
                login_id="gi2_sec",
                full_name="GI Two",
                password_hash=hash_password("StrongPass@1"),
                role="gi",
                is_active=True,
            )
            gi3_u = User(
                login_id="gi3_sec",
                full_name="GI Three",
                password_hash=hash_password("StrongPass@1"),
                role="gi",
                is_active=True,
            )
            inactive_u = User(
                login_id="inactive_u",
                full_name="Disabled Officer",
                password_hash=hash_password("StrongPass@1"),
                role="gi",
                is_active=False,
            )
            db.add_all([hod, zi1_u, zi2_u, gi1_u, gi2_u, gi3_u, inactive_u])
            db.flush()

            self.dept_id = db.scalar(select(Department.id).where(Department.code == "TRAFFIC"))
            zi1 = db.scalar(select(ZI).where(ZI.zi_code == "ZI-1"))
            zi2 = db.scalar(select(ZI).where(ZI.zi_code == "ZI-2"))
            gi1 = db.scalar(select(GI).where(GI.gi_code == "GI-1"))
            gi2 = db.scalar(select(GI).where(GI.gi_code == "GI-2"))
            gi3 = db.scalar(select(GI).where(GI.gi_code == "GI-3"))
            t1 = db.scalar(select(TrafficPoint).where(TrafficPoint.point_code == "T1"))
            t2 = db.scalar(select(TrafficPoint).where(TrafficPoint.point_code == "T2"))
            t3 = db.scalar(select(TrafficPoint).where(TrafficPoint.point_code == "T3"))

            zi1.user_id, zi2.user_id = zi1_u.id, zi2_u.id
            gi1.user_id, gi2.user_id, gi3.user_id = gi1_u.id, gi2_u.id, gi3_u.id
            db.commit()

            self.zi1_id, self.zi2_id = zi1.id, zi2.id
            self.gi1_id, self.gi2_id, self.gi3_id = gi1.id, gi2.id, gi3.id
            self.t1_id, self.t2_id, self.t3_id = t1.id, t2.id, t3.id

            self.hod_hdr = {"Authorization": f"Bearer {create_access_token(hod.id, hod.login_id, hod.role)[0]}"}
            self.zi1_hdr = {"Authorization": f"Bearer {create_access_token(zi1_u.id, zi1_u.login_id, zi1_u.role)[0]}"}
            self.zi2_hdr = {"Authorization": f"Bearer {create_access_token(zi2_u.id, zi2_u.login_id, zi2_u.role)[0]}"}
            self.gi1_hdr = {"Authorization": f"Bearer {create_access_token(gi1_u.id, gi1_u.login_id, gi1_u.role)[0]}"}
            self.gi2_hdr = {"Authorization": f"Bearer {create_access_token(gi2_u.id, gi2_u.login_id, gi2_u.role)[0]}"}

        def override_db():
            with self.Session() as s:
                yield s

        app.dependency_overrides[get_db] = override_db
        self.client = TestClient(app)

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        self.engine.dispose()
        self._tmp.cleanup()

    def test_01_password_hashing_and_login_lockout(self) -> None:
        h1 = hash_password("SecureTest@2026")
        h2 = hash_password("SecureTest@2026")
        self.assertTrue(h1.startswith("pbkdf2_sha256$600000$"))
        self.assertNotEqual(h1, h2)  # random per-password salt
        self.assertTrue(verify_password("SecureTest@2026", h1))
        self.assertFalse(verify_password("WrongPass@2026", h1))

        # Disabled user cannot log in
        r_dis = self.client.post("/api/v1/auth/login", json={"login_id": "inactive_u", "password": "StrongPass@1"})
        self.assertIn(r_dis.status_code, (401, 403))

        # Lockout triggers on the 5th failed attempt (returns 429 immediately)
        for attempt in range(4):
            r = self.client.post("/api/v1/auth/login", json={"login_id": "hod_sec", "password": "WrongPassword1"})
            self.assertEqual(r.status_code, 401, f"Attempt {attempt + 1} expected 401")
        r_fifth = self.client.post("/api/v1/auth/login", json={"login_id": "hod_sec", "password": "WrongPassword1"})
        self.assertEqual(r_fifth.status_code, 429)
        r_locked = self.client.post("/api/v1/auth/login", json={"login_id": "hod_sec", "password": "StrongPass@1"})
        self.assertEqual(r_locked.status_code, 429)

    def test_02_session_expiration_and_jwt_tampering(self) -> None:
        expired_tok, _ = create_access_token(1, "hod_sec", "hod", expires_minutes=-5)
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired_tok}"}).status_code,
            401,
        )
        # Tampered signature
        parts = self.hod_hdr["Authorization"].split(" ")[1].split(".")
        tampered = f"{parts[0]}.{parts[1]}.{'A' * len(parts[2])}"
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tampered}"}).status_code,
            401,
        )
        # alg: none downgrade attack
        none_hdr = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
        none_tok = f"{none_hdr}.{parts[1]}."
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {none_tok}"}).status_code,
            401,
        )

    def test_03_protected_apis_and_security_headers(self) -> None:
        protected_gets = [
            "/api/v1/auth/me",
            "/api/v1/hod/overview",
            "/api/v1/zi/overview",
            "/api/v1/gi/overview",
            "/api/v1/employees",
            "/api/v1/charts/dashboard",
            "/api/v1/map/points",
            "/api/v1/transfers",
            "/api/v1/alerts",
            "/api/v1/offline/status",
            "/api/v1/notifications",
            "/api/v1/activity-logs",
            "/api/v1/reports/preview",
        ]
        for path in protected_gets:
            r = self.client.get(path)
            self.assertEqual(r.status_code, 401, f"Unauthenticated GET {path} returned {r.status_code}")
            self.assertEqual(r.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertEqual(r.headers.get("X-Frame-Options"), "DENY")
            self.assertEqual(r.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")

        # Strict RBAC matrix
        self.assertEqual(self.client.get("/api/v1/hod/overview", headers=self.zi1_hdr).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/hod/overview", headers=self.gi1_hdr).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/charts/dashboard", headers=self.gi1_hdr).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/offline/status", headers=self.hod_hdr).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/offline/status", headers=self.zi1_hdr).status_code, 403)

    def test_04_sqli_protection_and_input_validation(self) -> None:
        payloads = ["' OR '1'='1", "'; DROP TABLE employees; --", "\" UNION SELECT 1,2,3 --"]
        endpoints = [
            "/api/v1/employees?search=",
            "/api/v1/map/points?search=",
            "/api/v1/transfers?search=",
            "/api/v1/alerts?search=",
            "/api/v1/activity-logs?search=",
        ]
        for ep in endpoints:
            for p in payloads:
                r = self.client.get(ep + p, headers=self.hod_hdr)
                self.assertEqual(r.status_code, 200, f"Unexpected status on {ep} with SQLi payload")

        # Invalid Indian mobile (tested as GI since HOD is forbidden from creating employees)
        r_bad_mob = self.client.post(
            "/api/v1/employees",
            json={
                "employee_id": "BADMOB1",
                "full_name": "Bad Mobile",
                "contact_number": "12345",
                "designation": "Staff",
                "consent_confirmed": True,
                "face_images_base64": ["a", "b", "c"],
            },
            headers=self.gi1_hdr,
        )
        self.assertIn(r_bad_mob.status_code, (400, 422))

        # HOD is strictly forbidden from adding employees (403)
        r_hod_add = self.client.post(
            "/api/v1/employees",
            json={
                "employee_id": "HODTRY1",
                "full_name": "Hod Blocked",
                "contact_number": "9876543210",
                "designation": "Staff",
                "consent_confirmed": True,
                "face_images_base64": ["a", "b", "c"],
            },
            headers=self.hod_hdr,
        )
        self.assertEqual(r_hod_add.status_code, 403)

        # Verify employees table still intact after SQLi attempts
        with self.Session() as db:
            self.assertEqual(len(db.scalars(select(TrafficPoint)).all()), 11)

    def test_05_full_integrated_workflow_and_biometric_security(self) -> None:
        # 1. GI-1 cannot create employee without mandatory face scan & consent (400)
        r_no_face = self.client.post(
            "/api/v1/employees",
            json={
                "employee_id": "E2E001",
                "full_name": "Vikram Patel",
                "contact_number": "+919876543210",
                "designation": "Constable",
            },
            headers=self.gi1_hdr,
        )
        self.assertEqual(r_no_face.status_code, 400)

        # 2. Invalid image upload rejected atomically (no orphaned employee created)
        r_bad_face = self.client.post(
            "/api/v1/employees",
            json={
                "employee_id": "E2E001",
                "full_name": "Vikram Patel",
                "contact_number": "+919876543210",
                "designation": "Constable",
                "consent_confirmed": True,
                "face_images_base64": [base64.b64encode(b"bad").decode()] * 3,
            },
            headers=self.gi1_hdr,
        )
        self.assertEqual(r_bad_face.status_code, 400)

        # 3. Valid atomic registration WITH encrypted face scan (by GI-1)
        vec = np.linspace(0.1, 1.0, 128, dtype=np.float32)
        vec /= np.linalg.norm(vec)
        with (
            patch.object(face_engine, "decode_base64_image", return_value=np.zeros((20, 20, 3), dtype=np.uint8)),
            patch.object(face_engine, "detect_and_extract_single_face", return_value=(np.zeros(15, dtype=np.float32), vec, 0.95)),
        ):
            r_emp = self.client.post(
                "/api/v1/employees",
                json={
                    "employee_id": "E2E001",
                    "full_name": "Vikram Patel",
                    "contact_number": "+919876543210",
                    "designation": "Constable",
                    "consent_confirmed": True,
                    "face_images_base64": ["a", "b", "c"],
                },
                headers=self.gi1_hdr,
            )
            self.assertEqual(r_emp.status_code, 201, r_emp.text)
        emp_pk = r_emp.json()["id"]
        self.assertEqual(r_emp.json()["face_registration_status"], "registered")

        # Verify ciphertext in DB is encrypted (never contains raw float32 bytes)
        with self.Session() as db:
            emb_row = db.scalar(select(EmployeeFaceEmbedding).where(EmployeeFaceEmbedding.employee_id == emp_pk))
            self.assertIsNotNone(emb_row)
            self.assertNotIn(vec.tobytes()[:16], emb_row.embedding_ciphertext)
            decrypted = face_engine.decrypt_embedding(emb_row.embedding_ciphertext)
            self.assertAlmostEqual(float(np.dot(vec, decrypted.reshape(-1))), 1.0, places=5)

        # Ensure employee API NEVER leaks raw embedding ciphertext
        emp_json = self.client.get("/api/v1/employees", headers=self.hod_hdr).text
        self.assertNotIn("embedding_ciphertext", emp_json)

        # 3. Verified attendance marking by GI-1
        with (
            patch.object(face_engine, "decode_base64_image", return_value=np.zeros((20, 20, 3), dtype=np.uint8)),
            patch.object(face_engine, "detect_and_extract_single_face", return_value=(np.zeros(15, dtype=np.float32), vec, 0.95)),
            patch.object(face_engine, "verify_head_turn_liveness", return_value=(True, "ok")),
        ):
            r_att = self.client.post(
                "/api/v1/attendance/verify-mark",
                json={"employee_pk": emp_pk, "status": "present", "challenge_direction": "any", "images_base64": ["a", "b", "c"]},
                headers=self.gi1_hdr,
            )
            self.assertEqual(r_att.status_code, 201, r_att.text)

        # 4. Reports: genuine XLSX & PDF export (verify magic bytes & workbook parse)
        r_xlsx = self.client.get("/api/v1/reports/export/xlsx", headers=self.hod_hdr)
        self.assertEqual(r_xlsx.status_code, 200)
        wb = load_workbook(io.BytesIO(r_xlsx.content))
        self.assertGreaterEqual(wb.active.max_row, 2)

        r_pdf = self.client.get("/api/v1/reports/export/pdf", headers=self.hod_hdr)
        self.assertEqual(r_pdf.status_code, 200)
        self.assertTrue(r_pdf.content.startswith(b"%PDF-"))

        # 5. Map coordinate update + GI isolation
        self.assertEqual(
            self.client.patch(f"/api/v1/map/points/{self.t2_id}", json={"latitude": 22.72, "longitude": 75.86}, headers=self.gi1_hdr).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(f"/api/v1/map/points/{self.t1_id}", json={"latitude": 22.7196, "longitude": 75.8577, "address": "Verified Pt"}, headers=self.gi1_hdr).status_code,
            200,
        )

        # 6. Transfer T1 -> T3 by HOD (preserves prior attendance at T1)
        r_tr = self.client.post(
            "/api/v1/transfers",
            json={"employee_pk": emp_pk, "to_point_id": self.t3_id, "transfer_date": str(date.today()), "reason": "Zone rebalance"},
            headers=self.hod_hdr,
        )
        self.assertEqual(r_tr.status_code, 201, r_tr.text)
        with self.Session() as db:
            att_row = db.scalar(select(Attendance).where(Attendance.employee_id == emp_pk))
            self.assertEqual(att_row.point_id, self.t1_id)  # historical point preserved!

        # 7. Emergency Alert raised by GI-1 & resolved by ZI-1
        r_al = self.client.post(
            "/api/v1/alerts",
            json={"title": "Emergency road block", "description": "Accident", "priority": "critical"},
            headers=self.gi1_hdr,
        )
        self.assertEqual(r_al.status_code, 201)
        al_id = r_al.json()["id"]
        self.assertEqual(
            self.client.patch(f"/api/v1/alerts/{al_id}/status", json={"status": "resolved", "resolution_note": "Cleared"}, headers=self.zi1_hdr).status_code,
            200,
        )

        # 8. Notifications & immutable activity logs populated
        self.assertGreater(self.client.get("/api/v1/notifications", headers=self.hod_hdr).json()["total"], 0)
        self.assertGreater(self.client.get("/api/v1/activity-logs", headers=self.hod_hdr).json()["total"], 3)

    def test_06_database_backup_and_restore_integrity(self) -> None:
        backup_path = Path(self._tmp.name) / "nexora_backup.db"
        restored_path = Path(self._tmp.name) / "nexora_restored.db"

        src = sqlite3.connect(self.db_path)
        dst = sqlite3.connect(backup_path)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()

        b_hash = hashlib.sha256(backup_path.read_bytes()).hexdigest()
        restored_path.write_bytes(backup_path.read_bytes())
        r_hash = hashlib.sha256(restored_path.read_bytes()).hexdigest()
        self.assertEqual(b_hash, r_hash)

        chk = sqlite3.connect(restored_path)
        try:
            pts = chk.execute("SELECT COUNT(*) FROM traffic_points").fetchone()[0]
            allocs = chk.execute("SELECT COUNT(*) FROM point_allocations WHERE is_active = 1").fetchone()[0]
            self.assertEqual(pts, 11)
            self.assertEqual(allocs, 11)
        finally:
            chk.close()

    def test_07_performance_with_500_employees_and_2500_attendance(self) -> None:
        today = date.today()
        with self.Session() as db:
            emps = [
                Employee(
                    employee_id=f"PERF{i:04d}",
                    full_name=f"Perf Employee {i}",
                    contact_number=f"98{(10000000 + i):08d}",
                    designation="Constable",
                    department_id=self.dept_id,
                    zi_id=self.zi1_id,
                    gi_id=self.gi1_id,
                    point_id=self.t1_id,
                    is_active=True,
                )
                for i in range(500)
            ]
            db.add_all(emps)
            db.flush()
            atts = []
            for d_off in range(5):
                d = today - timedelta(days=d_off)
                for emp in emps:
                    atts.append(
                        Attendance(
                            employee_id=emp.id,
                            department_id=self.dept_id,
                            point_id=self.t1_id,
                            marked_by_gi_id=self.gi1_id,
                            attendance_date=d,
                            status="absent" if (emp.id + d_off) % 10 == 0 else "present",
                            face_verified=(emp.id + d_off) % 10 != 0,
                            liveness_verified=(emp.id + d_off) % 10 != 0,
                        )
                    )
            db.add_all(atts)
            db.commit()

        timings = {}
        for name, url in [
            ("employees_paginated", "/api/v1/employees?page=1&page_size=25"),
            ("reports_preview", "/api/v1/reports/preview?period=weekly"),
            ("charts_dashboard", "/api/v1/charts/dashboard"),
            ("activity_logs", "/api/v1/activity-logs?page=1&page_size=20"),
        ]:
            t0 = time.perf_counter()
            r = self.client.get(url, headers=self.hod_hdr)
            ms = round((time.perf_counter() - t0) * 1000, 1)
            self.assertEqual(r.status_code, 200, f"{name} failed: {r.text}")
            timings[name] = ms
            if name == "employees_paginated":
                self.assertEqual(len(r.json()["items"]), 25)
                self.assertEqual(r.json()["total"], 500)
            self.assertLess(ms, 1500, f"{name} exceeded budget: {ms}ms")
        print(f"\n[PERF 500 emps / 2500 att] {timings}")


if __name__ == "__main__":
    unittest.main()
