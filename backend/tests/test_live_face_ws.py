"""Unit and WebSocket integration tests for live face registration & attendance.

Run from repository root:
    NEXORA\\backend\\.venv\\Scripts\\python.exe -m unittest NEXORA\\backend\\tests\\test_live_face_ws.py -v
"""

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["JWT_SECRET_KEY"] = "live-ws-isolated-test-secret-key-not-used-in-prod-1234567890"
os.environ["BIOMETRIC_ENCRYPTION_KEY"] = Fernet.generate_key().decode("ascii")
os.environ["FACE_REQUIRE_HEAD_TURN"] = "true"

from app.core.config import get_settings

get_settings.cache_clear()

from app.api.routes import face_ws
from app.core.security import (
    create_access_token,
    create_ws_ticket,
    decode_access_token,
    decode_ws_ticket,
    hash_password,
)
from app.db.seed import seed_initial_traffic_department
from app.db.session import Base, get_db
from app.main import app
from app.models import Attendance, Department, Employee, EmployeeFaceEmbedding, GI, TrafficPoint, User, ZI
from app.services import face_engine


def _fake_face(nose_offset_ratio: float) -> np.ndarray:
    """Create a synthetic 15-element YuNet face vector with desired normalized nose offset."""
    # right_eye_x = 100, left_eye_x = 200 -> midpoint = 150, eye_dist = 100
    nose_x = 150.0 + nose_offset_ratio * 100.0
    return np.array(
        [50, 50, 140, 160, 100, 100, 200, 100, nose_x, 140, 110, 170, 190, 170, 0.96],
        dtype=np.float32,
    )


def _norm_vec(values: list[float]) -> np.ndarray:
    arr = np.asarray(values, dtype=np.float32).reshape(1, -1)
    return arr / np.linalg.norm(arr)


def _fake_cosine(a: np.ndarray, b: np.ndarray) -> float:
    va = a.reshape(-1)
    vb = b.reshape(-1)
    return float(np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb)))


class LiveFaceEnginePrimitivesTest(unittest.TestCase):
    def test_ws_ticket_isolated_from_access_tokens(self) -> None:
        ticket, _ = create_ws_ticket(
            1, "gi_1", "gi", purpose="face_attendance", employee_pk=7, expires_seconds=60
        )
        claims = decode_ws_ticket(ticket, expected_purpose="face_attendance")
        self.assertEqual(claims["employee_pk"], 7)

        with self.assertRaises(ValueError):
            decode_access_token(ticket)
        with self.assertRaises(ValueError):
            decode_ws_ticket(ticket, expected_purpose="face_register")

        access_tok, _ = create_access_token(1, "gi_1", "gi")
        with self.assertRaises(ValueError):
            decode_ws_ticket(access_tok, expected_purpose="face_attendance")

    def test_live_turn_challenge_rejects_static_and_wrong_direction(self) -> None:
        challenge = face_engine.LiveTurnChallenge("left", required_samples=2)
        for _ in range(10):
            challenge.observe(_fake_face(0.0))
        self.assertEqual(challenge.phase, "turn")
        # Turning right when asked to turn left must NOT advance
        challenge.observe(_fake_face(0.25))
        challenge.observe(_fake_face(0.25))
        self.assertFalse(challenge.complete)
        self.assertEqual(challenge.phase, "turn")
        # Turning left then returning straight completes
        challenge.observe(_fake_face(-0.25))
        challenge.observe(_fake_face(-0.25))
        self.assertEqual(challenge.phase, "return")
        challenge.observe(_fake_face(0.0))
        challenge.observe(_fake_face(0.0))
        self.assertTrue(challenge.complete)

    def test_match_vote_window_requires_3_of_5(self) -> None:
        win = face_engine.MatchVoteWindow(window_size=5, required_matches=3)
        self.assertFalse(win.add(True))
        self.assertFalse(win.add(False))
        self.assertFalse(win.add(True))
        self.assertFalse(win.add(False))
        self.assertTrue(win.add(True))
        self.assertEqual(win.match_count, 3)

    def test_duplicate_and_ambiguous_detection(self) -> None:
        target = _norm_vec([1.0, 0.0, 0.0])
        competing = _norm_vec([0.34, 0.94, 0.0])  # ~0.34 similarity (<0.363, but close to 0.37)
        with patch.object(face_engine, "cosine_similarity", side_effect=_fake_cosine):
            dup, _ = face_engine.check_duplicate_or_ambiguous(
                target, [("EMP-DUP", target)], threshold=0.363, margin=0.05
            )
            self.assertEqual(dup, "EMP-DUP")

            ambig, _ = face_engine.check_duplicate_or_ambiguous(
                target,
                [("EMP-COMP", competing)],
                threshold=0.363,
                margin=0.05,
                target_best_score=0.37,
            )
            self.assertEqual(ambig, "EMP-COMP")

            clean, _ = face_engine.check_duplicate_or_ambiguous(
                target,
                [("EMP-OTHER", _norm_vec([0.0, 1.0, 0.0]))],
                threshold=0.363,
                margin=0.05,
                target_best_score=0.72,
            )
            self.assertIsNone(clean)


class LiveFaceWebSocketIntegrationTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        db_path = Path(self._tmp.name) / "nexora_live_ws.db"
        self.engine = create_engine(
            f"sqlite:///{db_path}", connect_args={"check_same_thread": False}
        )
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

        with self.Session() as db:
            seed_initial_traffic_department(db)
            dept = db.scalar(select(Department))
            gi_user = User(
                login_id="gi_live",
                full_name="Live GI",
                password_hash=hash_password("StrongPass@1"),
                role="gi",
                is_active=True,
            )
            zi_user = User(
                login_id="zi_live",
                full_name="Live ZI",
                password_hash=hash_password("StrongPass@1"),
                role="zi",
                is_active=True,
            )
            db.add_all([gi_user, zi_user])
            db.flush()
            zone = ZI(
                department_id=dept.id,
                user_id=zi_user.id,
                full_name="Zone Live",
                zi_code="ZN-LIVE",
                zone_name="Zone Live",
                is_active=True,
            )
            db.add(zone)
            db.flush()
            pt = TrafficPoint(
                department_id=dept.id,
                point_code="PT-LIVE-1",
                point_name="Main Junction",
                is_active=True,
            )
            db.add(pt)
            db.flush()
            gi = GI(
                department_id=dept.id,
                zi_id=zone.id,
                user_id=gi_user.id,
                full_name="Live GI",
                gi_code="GI-LIVE",
                is_active=True,
            )
            db.add(gi)
            db.flush()
            emp1 = Employee(
                employee_id="EMP-L1",
                full_name="Alice Live",
                contact_number="9999900001",
                department_id=dept.id,
                zi_id=zone.id,
                point_id=pt.id,
                gi_id=gi.id,
                face_registration_status="pending",
                is_active=True,
            )
            emp2 = Employee(
                employee_id="EMP-L2",
                full_name="Bob Live",
                contact_number="9999900002",
                department_id=dept.id,
                zi_id=zone.id,
                point_id=pt.id,
                gi_id=gi.id,
                face_registration_status="pending",
                is_active=True,
            )
            db.add_all([emp1, emp2])
            db.commit()
            self.gi_user_id = gi_user.id
            self.emp1_pk = emp1.id
            self.emp2_pk = emp2.id

        def _override_get_db():
            db = self.Session()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = _override_get_db
        self._orig_session_local = face_ws.SessionLocal
        face_ws.SessionLocal = self.Session
        self.client = TestClient(app)
        token, _ = create_access_token(self.gi_user_id, "gi_live", "gi")
        self.client.cookies.set(get_settings().auth_cookie_name, token)

    def tearDown(self) -> None:
        self.client.close()
        app.dependency_overrides.clear()
        face_ws.SessionLocal = self._orig_session_local
        self.engine.dispose()
        self._tmp.cleanup()

    def test_ws_register_auto_captures_5_varied_poses_and_marks_attendance(self) -> None:
        emb_alice = _norm_vec([1.0, 0.0, 0.0, 0.0])

        res = self.client.post(
            "/api/v1/faces/live-ticket",
            json={"employee_pk": self.emp1_pk, "consent_confirmed": True, "confirm_reregister": False},
        )
        self.assertEqual(res.status_code, 200)
        reg_ticket = res.json()
        turn_dir = reg_ticket["challenge_direction"]
        turn_offset = -0.26 if turn_dir == "left" else 0.26

        # Sequence: 2 center -> 2 turn -> 2 return (liveness done) -> 5 varied poses (center, center, left, left, right)
        offsets = [0.0, 0.0, turn_offset, turn_offset, 0.0, 0.0, 0.0, 0.0, -0.22, -0.22, 0.22]
        seq_iter = iter(offsets)

        def fake_process(_bytes):
            off = next(seq_iter, 0.0)
            face = _fake_face(off)
            return np.zeros((240, 320, 3), dtype=np.uint8), {
                "face_count": 1,
                "box": {"x": 50, "y": 50, "w": 140, "h": 160, "frame_w": 320, "frame_h": 240},
                "face": face,
                "confidence": 0.96,
                "quality_issue": None,
                "quality_score": 88.0,
            }

        with (
            patch.object(face_ws, "_process_frame_bytes", side_effect=fake_process),
            patch.object(face_engine, "extract_embedding_from_face", return_value=emb_alice),
            patch.object(face_engine, "cosine_similarity", side_effect=_fake_cosine),
            patch.object(face_ws, "MIN_CAPTURE_GAP_SECONDS", 0.0),
        ):
            with self.client.websocket_connect(f"{reg_ticket['ws_path']}?ticket={reg_ticket['ticket']}") as ws:
                last_msg = ws.receive_json()
                while not last_msg.get("done"):
                    ws.send_bytes(b"fake-jpeg")
                    last_msg = ws.receive_json()

        self.assertTrue(last_msg["done"])
        self.assertEqual(last_msg["state"], "ok")
        self.assertEqual(last_msg["samples_collected"], 5)
        with self.Session() as db:
            saved = db.scalars(
                select(EmployeeFaceEmbedding).where(EmployeeFaceEmbedding.employee_id == self.emp1_pk)
            ).all()
            self.assertEqual(len(saved), 5)

        # Now run live attendance WebSocket verification (3/5 votes after randomized head turn)
        att_res = self.client.post(
            "/api/v1/attendance/live-ticket",
            json={"employee_pk": self.emp1_pk, "status": "present"},
        )
        self.assertEqual(att_res.status_code, 200)
        att_ticket = att_res.json()
        a_dir = att_ticket["challenge_direction"]
        a_turn = -0.26 if a_dir == "left" else 0.26
        att_offsets = [0.0, 0.0, a_turn, a_turn, 0.0, 0.0, 0.0, 0.0, 0.0]
        att_iter = iter(att_offsets)

        def fake_att_process(_bytes):
            off = next(att_iter, 0.0)
            return np.zeros((240, 320, 3), dtype=np.uint8), {
                "face_count": 1,
                "box": {"x": 50, "y": 50, "w": 140, "h": 160, "frame_w": 320, "frame_h": 240},
                "face": _fake_face(off),
                "confidence": 0.96,
                "quality_issue": None,
                "quality_score": 90.0,
            }

        with (
            patch.object(face_ws, "_process_frame_bytes", side_effect=fake_att_process),
            patch.object(face_engine, "extract_embedding_from_face", return_value=emb_alice),
            patch.object(face_engine, "cosine_similarity", side_effect=_fake_cosine),
        ):
            with self.client.websocket_connect(f"{att_ticket['ws_path']}?ticket={att_ticket['ticket']}") as ws:
                last_msg = ws.receive_json()
                while not last_msg.get("done"):
                    ws.send_bytes(b"fake-jpeg")
                    last_msg = ws.receive_json()

        self.assertTrue(last_msg["done"])
        self.assertEqual(last_msg["state"], "ok")
        self.assertEqual(last_msg["match_votes"], 3)
        self.assertEqual(last_msg["attendance_status"], "present")

        with self.Session() as db:
            att = db.scalar(select(Attendance).where(Attendance.employee_id == self.emp1_pk))
            self.assertIsNotNone(att)
            self.assertTrue(att.face_verified)
            self.assertTrue(att.liveness_verified)

        # Duplicate attendance today must now be rejected with 409
        dup_res = self.client.post(
            "/api/v1/attendance/live-ticket",
            json={"employee_pk": self.emp1_pk, "status": "present"},
        )
        self.assertEqual(dup_res.status_code, 409)

    def test_ws_attendance_blocks_ambiguous_or_duplicate_employee(self) -> None:
        emb_shared = _norm_vec([0.0, 1.0, 0.0, 0.0])
        with self.Session() as db:
            for pk in (self.emp1_pk, self.emp2_pk):
                db.add(
                    EmployeeFaceEmbedding(
                        employee_id=pk,
                        sample_index=1,
                        embedding_ciphertext=face_engine.encrypt_embedding(emb_shared),
                        encryption_version="fernet-v1",
                        model_name="sface_2021dec",
                        quality_score=90.0,
                        is_active=True,
                    )
                )
            db.commit()

        att_res = self.client.post(
            "/api/v1/attendance/live-ticket",
            json={"employee_pk": self.emp1_pk, "status": "present"},
        )
        self.assertEqual(att_res.status_code, 200)
        att_ticket = att_res.json()
        a_turn = -0.26 if att_ticket["challenge_direction"] == "left" else 0.26
        offsets = [0.0, 0.0, a_turn, a_turn, 0.0, 0.0, 0.0]
        it = iter(offsets)

        def fake_proc(_bytes):
            return np.zeros((240, 320, 3), dtype=np.uint8), {
                "face_count": 1,
                "box": {"x": 50, "y": 50, "w": 140, "h": 160, "frame_w": 320, "frame_h": 240},
                "face": _fake_face(next(it, 0.0)),
                "confidence": 0.96,
                "quality_issue": None,
                "quality_score": 90.0,
            }

        with (
            patch.object(face_ws, "_process_frame_bytes", side_effect=fake_proc),
            patch.object(face_engine, "extract_embedding_from_face", return_value=emb_shared),
            patch.object(face_engine, "cosine_similarity", side_effect=_fake_cosine),
        ):
            with self.client.websocket_connect(f"{att_ticket['ws_path']}?ticket={att_ticket['ticket']}") as ws:
                ws.receive_json()
                seen_ambiguous = False
                for _ in range(7):
                    ws.send_bytes(b"fake-jpeg")
                    msg = ws.receive_json()
                    if msg.get("phase") == "ambiguous":
                        seen_ambiguous = True
                        break
                self.assertTrue(seen_ambiguous)

        with self.Session() as db:
            self.assertIsNone(db.scalar(select(Attendance).where(Attendance.employee_id == self.emp1_pk)))

    def test_ws_smooth_no_rotation_registration_and_attendance(self) -> None:
        emb_bob = _norm_vec([0.0, 0.0, 1.0, 0.0])

        def fake_straight(_bytes):
            return np.zeros((240, 320, 3), dtype=np.uint8), {
                "face_count": 1,
                "box": {"x": 50, "y": 50, "w": 140, "h": 160, "frame_w": 320, "frame_h": 240},
                "face": _fake_face(0.0),
                "confidence": 0.96,
                "quality_issue": None,
                "quality_score": 91.0,
            }

        reg_ticket = self.client.post(
            "/api/v1/faces/live-ticket",
            json={"employee_pk": self.emp2_pk, "consent_confirmed": True, "confirm_reregister": False},
        ).json()

        with (
            patch.object(get_settings(), "face_require_head_turn", False),
            patch.object(face_ws, "_process_frame_bytes", side_effect=fake_straight),
            patch.object(face_engine, "extract_embedding_from_face", return_value=emb_bob),
            patch.object(face_engine, "cosine_similarity", side_effect=_fake_cosine),
            patch.object(face_ws, "MIN_CAPTURE_GAP_SECONDS", 0.0),
        ):
            with self.client.websocket_connect(f"{reg_ticket['ws_path']}?ticket={reg_ticket['ticket']}") as ws:
                msg = ws.receive_json()
                self.assertIsNone(msg["challenge_direction"])
                while not msg.get("done"):
                    ws.send_bytes(b"fake-jpeg")
                    msg = ws.receive_json()
            self.assertEqual(msg["state"], "ok")
            self.assertEqual(msg["samples_collected"], 5)

            att_ticket = self.client.post(
                "/api/v1/attendance/live-ticket",
                json={"employee_pk": self.emp2_pk, "status": "present"},
            ).json()
            with self.client.websocket_connect(f"{att_ticket['ws_path']}?ticket={att_ticket['ticket']}") as ws:
                msg = ws.receive_json()
                self.assertIsNone(msg["challenge_direction"])
                while not msg.get("done"):
                    ws.send_bytes(b"fake-jpeg")
                    msg = ws.receive_json()
            self.assertEqual(msg["state"], "ok")
            self.assertEqual(msg["match_votes"], 3)

        with self.Session() as db:
            att = db.scalar(select(Attendance).where(Attendance.employee_id == self.emp2_pk))
            self.assertIsNotNone(att)
            self.assertTrue(att.face_verified)
            self.assertFalse(att.liveness_verified)


if __name__ == "__main__":
    unittest.main()
