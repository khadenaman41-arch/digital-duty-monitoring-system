"""Real-time WebSocket face registration & attendance verification routes.

Architecture:
    1. Frontend requests a short-lived single-purpose WS ticket over normal
       authenticated HTTP (`httpOnly` cookie / Bearer) via `/live-ticket`.
    2. Frontend opens a WebSocket directly to FastAPI sending raw JPEG binary
       frames (~3-5 fps).
    3. FastAPI runs YuNet + SFace + randomized head-turn liveness + quality
       checks + duplicate/ambiguous blocking + 3/5 vote window and streams
       live bounding boxes & guidance JSON back on every frame.
    4. Registration auto-captures 5 varied poses (left/center/right) and
       encrypts them with Fernet automatically. Attendance auto-marks once
       liveness and 3/5 votes confirm.
"""

import asyncio
from datetime import date, datetime, timezone
import json
import secrets
import time
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.config import get_settings
from app.core.security import create_ws_ticket, decode_ws_ticket
from app.db.session import SessionLocal, get_db
from app.models import Attendance, Employee, EmployeeFaceEmbedding, User
from app.services import face_engine
from app.services.attendance_service import save_verified_attendance
from app.services.auth_service import log_activity
from app.services.employee_service import _assert_employee_in_scope
from app.services.gi_service import resolve_caller_gi

router = APIRouter(tags=["Live Face WebSocket"])

TARGET_REG_SAMPLES = 5
MAX_PER_POSE = 2
MIN_CAPTURE_GAP_SECONDS = 0.45
SESSION_TIMEOUT_SECONDS = 120.0
VOTE_WINDOW_SIZE = 5
VOTE_REQUIRED_MATCHES = 3

authorized_staff = require_roles("hod", "zi", "gi")


class RegisterLiveTicketRequest(BaseModel):
    employee_pk: int
    consent_confirmed: bool = False
    confirm_reregister: bool = False


class AttendanceLiveTicketRequest(BaseModel):
    employee_pk: int
    status: Literal["present", "half_day"] = "present"


class LiveTicketResponse(BaseModel):
    ticket: str
    expires_at: int
    ws_path: str
    challenge_direction: Literal["left", "right"]
    target_samples: int | None = None


def _is_origin_allowed(websocket: WebSocket) -> bool:
    origin = websocket.headers.get("origin")
    if not origin:
        # Non-browser clients (e.g., automated tests) may omit Origin
        return True
    allowed = {o.rstrip("/").lower() for o in get_settings().cors_origin_list}
    return origin.rstrip("/").lower() in allowed


def _load_other_employee_embeddings(db: Session, exclude_employee_pk: int) -> list[tuple[str, Any]]:
    rows = db.execute(
        select(Employee.employee_id, EmployeeFaceEmbedding.embedding_ciphertext)
        .join(Employee, Employee.id == EmployeeFaceEmbedding.employee_id)
        .where(
            EmployeeFaceEmbedding.employee_id != exclude_employee_pk,
            EmployeeFaceEmbedding.is_active.is_(True),
            Employee.is_active.is_(True),
        )
    ).all()
    return [(code, face_engine.decrypt_embedding(cipher)) for code, cipher in rows]


def _load_target_embeddings(db: Session, employee_pk: int) -> list[Any]:
    rows = db.scalars(
        select(EmployeeFaceEmbedding).where(
            EmployeeFaceEmbedding.employee_id == employee_pk,
            EmployeeFaceEmbedding.is_active.is_(True),
        )
    ).all()
    return [face_engine.decrypt_embedding(r.embedding_ciphertext) for r in rows]


def _process_frame_bytes(frame_bytes: bytes) -> tuple[Any, dict[str, Any]]:
    frame = face_engine.decode_raw_image_bytes(frame_bytes)
    analysis = face_engine.analyze_live_frame(frame)
    return frame, analysis


@router.post("/faces/live-ticket", response_model=LiveTicketResponse)
def issue_registration_ticket(
    payload: RegisterLiveTicketRequest,
    user: User = Depends(authorized_staff),
    db: Session = Depends(get_db),
) -> LiveTicketResponse:
    emp = _assert_employee_in_scope(db, user, payload.employee_pk)
    if not payload.consent_confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit employee biometric consent is required before registration.",
        )

    existing_count = int(
        db.scalar(
            select(func.count(EmployeeFaceEmbedding.id)).where(
                EmployeeFaceEmbedding.employee_id == emp.id,
                EmployeeFaceEmbedding.is_active.is_(True),
            )
        )
        or 0
    )
    if existing_count > 0 and not payload.confirm_reregister:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This employee already has registered face embeddings. Explicit confirmation is required to re-register.",
        )

    direction: Literal["left", "right"] = secrets.choice(("left", "right"))
    ticket, exp = create_ws_ticket(
        user.id,
        user.login_id,
        user.role,
        purpose="face_register",
        employee_pk=emp.id,
        extra={
            "consent_confirmed": True,
            "confirm_reregister": bool(payload.confirm_reregister),
            "challenge_direction": direction,
        },
        expires_seconds=90,
    )
    return LiveTicketResponse(
        ticket=ticket,
        expires_at=exp,
        ws_path=f"{get_settings().api_v1_prefix}/faces/ws/register",
        challenge_direction=direction,
        target_samples=TARGET_REG_SAMPLES,
    )


@router.post("/attendance/live-ticket", response_model=LiveTicketResponse)
def issue_attendance_ticket(
    payload: AttendanceLiveTicketRequest,
    user: User = Depends(require_roles("gi")),
    db: Session = Depends(get_db),
) -> LiveTicketResponse:
    gi, _, _ = resolve_caller_gi(db, user)
    emp = db.get(Employee, payload.employee_pk)
    if emp is None or emp.gi_id != gi.id or not emp.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to mark attendance for this employee.",
        )

    today = date.today()
    existing = db.scalar(
        select(Attendance).where(
            Attendance.employee_id == emp.id,
            Attendance.attendance_date == today,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Attendance for '{emp.employee_id}' is already marked today as '{existing.status}'.",
        )

    has_embeddings = int(
        db.scalar(
            select(func.count(EmployeeFaceEmbedding.id)).where(
                EmployeeFaceEmbedding.employee_id == emp.id,
                EmployeeFaceEmbedding.is_active.is_(True),
            )
        )
        or 0
    )
    if has_embeddings == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No registered face embeddings found for this employee. Complete face registration first.",
        )

    direction: Literal["left", "right"] = secrets.choice(("left", "right"))
    ticket, exp = create_ws_ticket(
        user.id,
        user.login_id,
        user.role,
        purpose="face_attendance",
        employee_pk=emp.id,
        extra={
            "status": payload.status,
            "challenge_direction": direction,
        },
        expires_seconds=90,
    )
    return LiveTicketResponse(
        ticket=ticket,
        expires_at=exp,
        ws_path=f"{get_settings().api_v1_prefix}/attendance/ws/verify",
        challenge_direction=direction,
    )


async def _send_json_safe(websocket: WebSocket, data: dict[str, Any]) -> None:
    await websocket.send_text(json.dumps(data))


@router.websocket("/faces/ws/register")
async def ws_live_register(websocket: WebSocket) -> None:
    if not _is_origin_allowed(websocket):
        await websocket.close(code=4403, reason="Origin not permitted.")
        return

    ticket = websocket.query_params.get("ticket", "").strip()
    try:
        claims = decode_ws_ticket(ticket, expected_purpose="face_register")
        user_id = int(claims["sub"])
        employee_pk = int(claims["employee_pk"])
        consent_confirmed = bool(claims.get("consent_confirmed", False))
        confirm_reregister = bool(claims.get("confirm_reregister", False))
        direction = str(claims.get("challenge_direction", "left"))
        if direction not in ("left", "right"):
            direction = "left"
    except (ValueError, KeyError, TypeError) as exc:
        await websocket.close(code=4401, reason=str(exc))
        return

    await websocket.accept()
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if user is None or not user.is_active or user.role not in ("hod", "zi", "gi"):
            await _send_json_safe(websocket, {"state": "error", "error": "Unauthorized account.", "done": True})
            await websocket.close(code=4401)
            return

        if not consent_confirmed:
            await _send_json_safe(
                websocket,
                {"state": "error", "error": "Explicit biometric consent is required.", "done": True},
            )
            await websocket.close(code=4403)
            return

        try:
            emp = _assert_employee_in_scope(db, user, employee_pk)
        except HTTPException as exc:
            await _send_json_safe(websocket, {"state": "error", "error": str(exc.detail), "done": True})
            await websocket.close(code=4403)
            return

        existing_count = int(
            db.scalar(
                select(func.count(EmployeeFaceEmbedding.id)).where(
                    EmployeeFaceEmbedding.employee_id == emp.id,
                    EmployeeFaceEmbedding.is_active.is_(True),
                )
            )
            or 0
        )
        if existing_count > 0 and not confirm_reregister:
            await _send_json_safe(
                websocket,
                {
                    "state": "error",
                    "error": "Employee already has registered face data. Confirm re-registration first.",
                    "done": True,
                },
            )
            await websocket.close(code=4409)
            return

        try:
            other_embeddings = await asyncio.to_thread(_load_other_employee_embeddings, db, emp.id)
        except RuntimeError as exc:
            await _send_json_safe(websocket, {"state": "error", "error": str(exc), "done": True})
            await websocket.close(code=1011)
            return

        settings = get_settings()
        threshold = settings.face_match_threshold
        require_head_turn = settings.face_require_head_turn
        active_direction = direction if require_head_turn else None
        challenge = face_engine.LiveTurnChallenge(direction, required_samples=2)
        pose_counts: dict[str, int] = {"left": 0, "center": 0, "right": 0}
        captured_embeddings: list[Any] = []
        captured_quality: list[float] = []
        last_capture_at = 0.0
        started_at = time.monotonic()

        await _send_json_safe(
            websocket,
            {
                "state": "info",
                "phase": challenge.phase if require_head_turn else "capture",
                "box": None,
                "message": (
                    challenge.instruction
                    if require_head_turn
                    else "Look straight at the camera — auto-capturing 5 face samples."
                ),
                "samples_collected": 0,
                "target_samples": TARGET_REG_SAMPLES,
                "pose_counts": pose_counts,
                "challenge_direction": active_direction,
                "done": False,
            },
        )

        while True:
            if time.monotonic() - started_at > SESSION_TIMEOUT_SECONDS:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "timeout",
                        "error": "Registration timed out. Please retry in good lighting.",
                        "done": True,
                    },
                )
                break

            try:
                raw = await asyncio.wait_for(websocket.receive(), timeout=5.0)
            except asyncio.TimeoutError:
                continue
            except WebSocketDisconnect:
                break

            if raw.get("type") == "websocket.disconnect":
                break
            frame_bytes = raw.get("bytes")
            if not frame_bytes:
                continue

            try:
                frame, analysis = await asyncio.to_thread(_process_frame_bytes, frame_bytes)
            except ValueError as exc:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": None,
                        "message": str(exc),
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue
            except RuntimeError as exc:
                await _send_json_safe(
                    websocket,
                    {"state": "error", "error": str(exc), "done": True},
                )
                break

            face_count = analysis["face_count"]
            box = analysis["box"]
            quality_issue = analysis["quality_issue"]
            quality_score = analysis["quality_score"]

            if face_count > 1:
                challenge = face_engine.LiveTurnChallenge(direction, required_samples=2)
                captured_embeddings.clear()
                captured_quality.clear()
                pose_counts = {"left": 0, "center": 0, "right": 0}
                last_capture_at = 0.0
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "multiple_faces",
                        "box": None,
                        "message": "Multiple faces detected — samples reset. Keep only one person in view.",
                        "samples_collected": 0,
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            if face_count == 0 or analysis["face"] is None:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": None,
                        "message": quality_issue or "No face detected.",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            face = analysis["face"]

            if quality_issue:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": box,
                        "quality_score": quality_score,
                        "message": quality_issue,
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            if require_head_turn and not challenge.complete:
                challenge.observe(face)
                if not challenge.complete:
                    await _send_json_safe(
                        websocket,
                        {
                            "state": "info",
                            "phase": challenge.phase,
                            "box": box,
                            "quality_score": quality_score,
                            "message": challenge.instruction,
                            "samples_collected": len(captured_embeddings),
                            "target_samples": TARGET_REG_SAMPLES,
                            "pose_counts": pose_counts,
                            "challenge_direction": active_direction,
                            "done": False,
                        },
                    )
                    continue

            # Auto-capture 5 quality samples (varied poses when head-turn mode is enabled, smooth straight-on otherwise)
            now_mono = time.monotonic()
            pose = face_engine.face_pose_category(face, challenge.baseline) if require_head_turn else "center"
            if pose is None:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": "capture",
                        "box": box,
                        "quality_score": quality_score,
                        "message": "Landmarks unclear — face the camera slightly more clearly.",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": active_direction,
                        "done": False,
                    },
                )
                continue

            if require_head_turn and pose_counts[pose] >= MAX_PER_POSE:
                needed_pose = min(pose_counts, key=lambda k: pose_counts[k])
                pose_hint = (
                    "Look straight at the camera"
                    if needed_pose == "center"
                    else f"Turn your head slightly to the {needed_pose.upper()}"
                )
                await _send_json_safe(
                    websocket,
                    {
                        "state": "info",
                        "phase": "capture",
                        "box": box,
                        "quality_score": quality_score,
                        "message": f"{pose_hint} for a varied angle ({len(captured_embeddings)}/{TARGET_REG_SAMPLES}).",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": active_direction,
                        "done": False,
                    },
                )
                continue

            if now_mono - last_capture_at < MIN_CAPTURE_GAP_SECONDS:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "ok",
                        "phase": "capture",
                        "box": box,
                        "quality_score": quality_score,
                        "message": f"Hold steady... capturing {pose} angle ({len(captured_embeddings)}/{TARGET_REG_SAMPLES}).",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            embedding = await asyncio.to_thread(face_engine.extract_embedding_from_face, frame, face)

            # Check duplicate against all other active employees
            dup_code, _ = await asyncio.to_thread(
                face_engine.check_duplicate_or_ambiguous,
                embedding,
                other_embeddings,
                threshold=threshold,
            )
            if dup_code is not None:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "duplicate",
                        "box": box,
                        "error": f"This face appears to already be registered under Employee ID '{dup_code}'. Registration stopped.",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "done": True,
                    },
                )
                break

            # Verify same person as sample 1
            if captured_embeddings:
                same_score = await asyncio.to_thread(
                    face_engine.cosine_similarity, captured_embeddings[0], embedding
                )
                if same_score < threshold:
                    await _send_json_safe(
                        websocket,
                        {
                            "state": "error",
                            "phase": "person_changed",
                            "box": box,
                            "error": "Face changed during registration. No samples were saved; please retry with one person.",
                            "samples_collected": len(captured_embeddings),
                            "target_samples": TARGET_REG_SAMPLES,
                            "pose_counts": pose_counts,
                            "done": True,
                        },
                    )
                    break

            captured_embeddings.append(embedding)
            captured_quality.append(quality_score)
            pose_counts[pose] += 1
            last_capture_at = now_mono

            if len(captured_embeddings) >= TARGET_REG_SAMPLES:
                now_utc = datetime.now(timezone.utc)
                try:
                    # Re-check existing count inside commit path
                    has_existing = int(
                        db.scalar(
                            select(func.count(EmployeeFaceEmbedding.id)).where(
                                EmployeeFaceEmbedding.employee_id == emp.id,
                                EmployeeFaceEmbedding.is_active.is_(True),
                            )
                        )
                        or 0
                    )
                    if has_existing > 0 and not confirm_reregister:
                        raise RuntimeError("Re-registration confirmation required.")
                    if has_existing > 0:
                        db.execute(
                            delete(EmployeeFaceEmbedding).where(
                                EmployeeFaceEmbedding.employee_id == emp.id
                            )
                        )
                    for idx, (s_emb, q_score) in enumerate(
                        zip(captured_embeddings, captured_quality), start=1
                    ):
                        db.add(
                            EmployeeFaceEmbedding(
                                employee_id=emp.id,
                                sample_index=idx,
                                embedding_ciphertext=face_engine.encrypt_embedding(s_emb),
                                encryption_version=face_engine.ENCRYPTION_VERSION,
                                model_name=face_engine.MODEL_LABEL,
                                quality_score=q_score,
                                consent_recorded_at=now_utc,
                                captured_by_user_id=user.id,
                                is_active=True,
                            )
                        )
                    emp.face_registration_status = "registered"
                    emp.face_consent_at = now_utc
                    log_activity(
                        db,
                        action="face_reregistered" if has_existing > 0 else "face_registered",
                        user=user,
                        entity_type="employee",
                        entity_id=emp.id,
                        details={
                            "employee_id": emp.employee_id,
                            "samples_saved": len(captured_embeddings),
                            "mode": "live_ws",
                            "pose_counts": pose_counts,
                        },
                    )
                    db.commit()
                except Exception as exc:
                    db.rollback()
                    await _send_json_safe(
                        websocket,
                        {"state": "error", "error": f"Failed to save encrypted face data: {exc}", "done": True},
                    )
                    break

                await _send_json_safe(
                    websocket,
                    {
                        "state": "ok",
                        "phase": "complete",
                        "box": box,
                        "quality_score": quality_score,
                        "message": f"Saved {len(captured_embeddings)} encrypted face samples for '{emp.employee_id}'.",
                        "samples_collected": len(captured_embeddings),
                        "target_samples": TARGET_REG_SAMPLES,
                        "pose_counts": pose_counts,
                        "quality_scores": captured_quality,
                        "challenge_direction": direction,
                        "done": True,
                    },
                )
                break

            needed_pose = min(pose_counts, key=lambda k: pose_counts[k])
            next_hint = (
                "Look straight"
                if needed_pose == "center"
                else f"turn slightly {needed_pose.upper()}"
            )
            await _send_json_safe(
                websocket,
                {
                    "state": "ok",
                    "phase": "capture",
                    "box": box,
                    "quality_score": quality_score,
                    "message": f"Captured {pose} ({len(captured_embeddings)}/{TARGET_REG_SAMPLES}) — now {next_hint}.",
                    "samples_collected": len(captured_embeddings),
                    "target_samples": TARGET_REG_SAMPLES,
                    "pose_counts": pose_counts,
                    "challenge_direction": direction,
                    "done": False,
                },
            )
    finally:
        db.close()
        try:
            await websocket.close()
        except Exception:
            pass


@router.websocket("/attendance/ws/verify")
async def ws_live_attendance(websocket: WebSocket) -> None:
    if not _is_origin_allowed(websocket):
        await websocket.close(code=4403, reason="Origin not permitted.")
        return

    ticket = websocket.query_params.get("ticket", "").strip()
    try:
        claims = decode_ws_ticket(ticket, expected_purpose="face_attendance")
        user_id = int(claims["sub"])
        employee_pk = int(claims["employee_pk"])
        target_status = str(claims.get("status", "present"))
        if target_status not in ("present", "half_day"):
            target_status = "present"
        direction = str(claims.get("challenge_direction", "left"))
        if direction not in ("left", "right"):
            direction = "left"
    except (ValueError, KeyError, TypeError) as exc:
        await websocket.close(code=4401, reason=str(exc))
        return

    await websocket.accept()
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if user is None or not user.is_active or user.role != "gi":
            await _send_json_safe(websocket, {"state": "error", "error": "Only assigned GI can mark attendance.", "done": True})
            await websocket.close(code=4403)
            return

        try:
            gi, dept, _ = resolve_caller_gi(db, user)
        except HTTPException as exc:
            await _send_json_safe(websocket, {"state": "error", "error": str(exc.detail), "done": True})
            await websocket.close(code=4403)
            return

        emp = db.get(Employee, employee_pk)
        if emp is None or emp.gi_id != gi.id or not emp.is_active:
            await _send_json_safe(
                websocket,
                {"state": "error", "error": "You are not authorized to mark attendance for this employee.", "done": True},
            )
            await websocket.close(code=4403)
            return

        today = date.today()
        existing = db.scalar(
            select(Attendance).where(
                Attendance.employee_id == emp.id,
                Attendance.attendance_date == today,
            )
        )
        if existing is not None:
            await _send_json_safe(
                websocket,
                {
                    "state": "error",
                    "error": f"Attendance for '{emp.employee_id}' is already marked today as '{existing.status}'.",
                    "done": True,
                },
            )
            await websocket.close(code=4409)
            return

        try:
            target_embeddings = await asyncio.to_thread(_load_target_embeddings, db, emp.id)
            if not target_embeddings:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "error": "No registered face embeddings found. Complete face registration first.",
                        "done": True,
                    },
                )
                await websocket.close(code=4400)
                return
            other_embeddings = await asyncio.to_thread(_load_other_employee_embeddings, db, emp.id)
        except RuntimeError as exc:
            await _send_json_safe(websocket, {"state": "error", "error": str(exc), "done": True})
            await websocket.close(code=1011)
            return

        settings = get_settings()
        threshold = settings.face_match_threshold
        margin = settings.face_match_margin
        require_head_turn = settings.face_require_head_turn
        active_direction = direction if require_head_turn else None
        challenge = face_engine.LiveTurnChallenge(direction, required_samples=2)
        vote_window = face_engine.MatchVoteWindow(
            window_size=VOTE_WINDOW_SIZE,
            required_matches=VOTE_REQUIRED_MATCHES,
        )
        started_at = time.monotonic()

        await _send_json_safe(
            websocket,
            {
                "state": "info",
                "phase": challenge.phase if require_head_turn else "verify",
                "box": None,
                "message": (
                    challenge.instruction
                    if require_head_turn
                    else "Look straight at the camera to verify your face."
                ),
                "match_votes": 0,
                "required_votes": VOTE_REQUIRED_MATCHES,
                "similarity_score": None,
                "challenge_direction": active_direction,
                "done": False,
            },
        )

        while True:
            if time.monotonic() - started_at > SESSION_TIMEOUT_SECONDS:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "timeout",
                        "error": "Attendance verification timed out. Please retry.",
                        "done": True,
                    },
                )
                break

            try:
                raw = await asyncio.wait_for(websocket.receive(), timeout=5.0)
            except asyncio.TimeoutError:
                continue
            except WebSocketDisconnect:
                break

            if raw.get("type") == "websocket.disconnect":
                break

            # Allow updating Present / Half Day mid-session before final mark
            text_payload = raw.get("text")
            if text_payload:
                try:
                    msg = json.loads(text_payload)
                    if msg.get("type") == "set_status" and msg.get("status") in ("present", "half_day"):
                        target_status = msg["status"]
                except (json.JSONDecodeError, TypeError):
                    pass
                continue

            frame_bytes = raw.get("bytes")
            if not frame_bytes:
                continue

            try:
                frame, analysis = await asyncio.to_thread(_process_frame_bytes, frame_bytes)
            except ValueError as exc:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": None,
                        "message": str(exc),
                        "match_votes": vote_window.match_count,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": None,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue
            except RuntimeError as exc:
                await _send_json_safe(
                    websocket,
                    {"state": "error", "error": str(exc), "done": True},
                )
                break

            face_count = analysis["face_count"]
            box = analysis["box"]
            quality_issue = analysis["quality_issue"]

            if face_count > 1:
                challenge = face_engine.LiveTurnChallenge(direction, required_samples=2)
                vote_window.reset()
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "multiple_faces",
                        "box": None,
                        "message": "Multiple faces detected — verification reset. Clear other people from view.",
                        "match_votes": 0,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": None,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            if face_count == 0 or analysis["face"] is None:
                vote_window.reset()
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": None,
                        "message": quality_issue or "No face detected.",
                        "match_votes": 0,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": None,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            face = analysis["face"]

            if quality_issue:
                vote_window.reset()
                await _send_json_safe(
                    websocket,
                    {
                        "state": "warn",
                        "phase": challenge.phase,
                        "box": box,
                        "message": quality_issue,
                        "match_votes": 0,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": None,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            if require_head_turn and not challenge.complete:
                challenge.observe(face)
                if not challenge.complete:
                    await _send_json_safe(
                        websocket,
                        {
                            "state": "info",
                            "phase": challenge.phase,
                            "box": box,
                            "message": challenge.instruction,
                            "match_votes": 0,
                            "required_votes": VOTE_REQUIRED_MATCHES,
                            "similarity_score": None,
                            "challenge_direction": active_direction,
                            "done": False,
                        },
                    )
                    continue

            # Liveness verified -> run SFace match + duplicate/ambiguous check + 3/5 vote window
            def _match_target(curr_frame, curr_face):
                emb = face_engine.extract_embedding_from_face(curr_frame, curr_face)
                score = max(face_engine.cosine_similarity(emb, s_emb) for s_emb in target_embeddings)
                return emb, float(score)

            live_emb, best_score = await asyncio.to_thread(_match_target, frame, face)
            score_display = round(best_score, 3)

            if best_score < threshold:
                vote_window.add(False)
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "verify",
                        "box": box,
                        "message": f"Face does not match {emp.employee_id} (score {score_display}).",
                        "match_votes": vote_window.match_count,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": score_display,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            # Block duplicate / ambiguous match against other active employees
            comp_code, _ = await asyncio.to_thread(
                face_engine.check_duplicate_or_ambiguous,
                live_emb,
                other_embeddings,
                threshold=threshold,
                margin=margin,
                target_best_score=best_score,
            )
            if comp_code is not None:
                vote_window.add(False)
                log_activity(
                    db,
                    action="attendance_ambiguous_face",
                    user=user,
                    entity_type="employee",
                    entity_id=emp.id,
                    details={
                        "employee_id": emp.employee_id,
                        "conflicting_employee_id": comp_code,
                        "mode": "live_ws",
                    },
                )
                db.commit()
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "ambiguous",
                        "box": box,
                        "message": "Ambiguous match with another registered profile — attendance blocked.",
                        "match_votes": vote_window.match_count,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": score_display,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            confirmed = vote_window.add(True)
            if not confirmed:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "ok",
                        "phase": "verify",
                        "box": box,
                        "message": f"Matching {emp.employee_id}... ({vote_window.match_count}/{VOTE_REQUIRED_MATCHES} frames confirmed)",
                        "match_votes": vote_window.match_count,
                        "required_votes": VOTE_REQUIRED_MATCHES,
                        "similarity_score": score_display,
                        "challenge_direction": direction,
                        "done": False,
                    },
                )
                continue

            # Final race-safe duplicate check right before saving
            dup_today = db.scalar(
                select(Attendance).where(
                    Attendance.employee_id == emp.id,
                    Attendance.attendance_date == today,
                )
            )
            if dup_today is not None:
                await _send_json_safe(
                    websocket,
                    {
                        "state": "error",
                        "phase": "duplicate_attendance",
                        "error": f"Attendance for '{emp.employee_id}' is already marked today as '{dup_today.status}'.",
                        "done": True,
                    },
                )
                break

            record = save_verified_attendance(
                db,
                user=user,
                emp=emp,
                gi_id=gi.id,
                dept_id=dept.id,
                target_status=target_status,
                reason=(
                    "Live WebSocket verification: SFace match (3/5 vote), duplicate check, and randomized head-turn liveness."
                    if require_head_turn
                    else "Live WebSocket verification: fast straight-on SFace match (3/5 vote) and duplicate check."
                ),
                attendance_date=today,
                liveness_verified=require_head_turn,
            )

            await _send_json_safe(
                websocket,
                {
                    "state": "ok",
                    "phase": "complete",
                    "box": box,
                    "message": f"Attendance marked as '{target_status.replace('_', ' ').title()}' for {emp.full_name}.",
                    "match_votes": vote_window.match_count,
                    "required_votes": VOTE_REQUIRED_MATCHES,
                    "similarity_score": score_display,
                    "challenge_direction": direction,
                    "attendance_id": record.id,
                    "attendance_status": record.status,
                    "done": True,
                },
            )
            break
    finally:
        db.close()
        try:
            await websocket.close()
        except Exception:
            pass
