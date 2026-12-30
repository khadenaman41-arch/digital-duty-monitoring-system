"""Server-side face-verified attendance marking & audited correction service (Part 10).

Strictly enforces:
    - Only assigned GI can mark attendance.
    - Present and Half Day REQUIRE real server-side SFace match + head-turn liveness.
    - Duplicate attendance for the same employee + date is blocked (409).
    - NO GPS / latitude / longitude verification or tracking.
"""

from datetime import date, datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Attendance, AttendanceAuditLog, Employee, EmployeeFaceEmbedding, GI, Notification, User
from app.schemas.attendance import VerifyMarkAttendanceResponse
from app.services import face_engine
from app.services.auth_service import log_activity
from app.services.gi_service import resolve_caller_gi


def verify_and_mark_attendance(
    db: Session,
    *,
    user: User,
    employee_pk: int,
    target_status: str,
    challenge_direction: str,
    images_base64: list[str],
) -> VerifyMarkAttendanceResponse:
    gi, dept, _ = resolve_caller_gi(db, user)
    emp = db.get(Employee, employee_pk)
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

    stored_rows = db.scalars(
        select(EmployeeFaceEmbedding).where(
            EmployeeFaceEmbedding.employee_id == emp.id,
            EmployeeFaceEmbedding.is_active.is_(True),
        )
    ).all()
    if not stored_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No registered face embeddings found for this employee. Complete face registration first.",
        )

    # Extract single face + embedding from each ordered live frame
    faces = []
    live_embeddings = []
    for idx, img_b64 in enumerate(images_base64, start=1):
        try:
            frame = face_engine.decode_base64_image(img_b64)
            face_box, emb, _ = face_engine.detect_and_extract_single_face(frame)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Frame {idx}: {exc}",
            ) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        faces.append(face_box)
        live_embeddings.append(emb)

    # Real geometric head-turn liveness check (rejects flat static photos!)
    liveness_ok, liveness_msg = face_engine.verify_head_turn_liveness(
        faces,
        expected_direction=challenge_direction,
    )
    if not liveness_ok:
        log_activity(
            db,
            action="attendance_liveness_failed",
            user=user,
            entity_type="employee",
            entity_id=emp.id,
            details={"employee_id": emp.employee_id},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=liveness_msg)

    # Decrypt registered embeddings temporarily in memory and verify cosine similarity
    try:
        stored_embeddings = [face_engine.decrypt_embedding(row.embedding_ciphertext) for row in stored_rows]
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    threshold = get_settings().face_match_threshold
    margin = get_settings().face_match_margin
    # Compare center baseline and final center frame against stored embeddings
    center_live = [live_embeddings[0], live_embeddings[-1]]
    best_scores = [
        max(face_engine.cosine_similarity(live_emb, s_emb) for s_emb in stored_embeddings)
        for live_emb in center_live
    ]
    min_center_score = min(best_scores)
    best_score = round(max(best_scores), 3)

    if min_center_score < threshold:
        log_activity(
            db,
            action="attendance_face_mismatch",
            user=user,
            entity_type="employee",
            entity_id=emp.id,
            details={"employee_id": emp.employee_id},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Face verification failed: live face does not match the selected employee.",
        )

    # Duplicate / ambiguous match protection against all other active employees
    other_rows = db.execute(
        select(Employee.employee_id, EmployeeFaceEmbedding.embedding_ciphertext)
        .join(Employee, Employee.id == EmployeeFaceEmbedding.employee_id)
        .where(
            EmployeeFaceEmbedding.employee_id != emp.id,
            EmployeeFaceEmbedding.is_active.is_(True),
            Employee.is_active.is_(True),
        )
    ).all()
    if other_rows:
        try:
            other_embeddings = [
                (code, face_engine.decrypt_embedding(cipher))
                for code, cipher in other_rows
            ]
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        for live_emb, target_score in zip(center_live, best_scores):
            comp_code, _ = face_engine.check_duplicate_or_ambiguous(
                live_emb,
                other_embeddings,
                threshold=threshold,
                margin=margin,
                target_best_score=target_score,
            )
            if comp_code is not None:
                log_activity(
                    db,
                    action="attendance_ambiguous_face",
                    user=user,
                    entity_type="employee",
                    entity_id=emp.id,
                    details={"employee_id": emp.employee_id, "conflicting_employee_id": comp_code},
                )
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Face verification blocked: ambiguous match with another registered profile.",
                )

    record = save_verified_attendance(
        db,
        user=user,
        emp=emp,
        gi_id=gi.id,
        dept_id=dept.id,
        target_status=target_status,
        reason="Verified via SFace matching and head-turn liveness check.",
        attendance_date=today,
    )

    return VerifyMarkAttendanceResponse(
        attendance_id=record.id,
        employee_pk=emp.id,
        employee_id=emp.employee_id,
        attendance_date=record.attendance_date,
        marked_at=record.marked_at,
        status=target_status,  # type: ignore[arg-type]
        face_verified=True,
        liveness_verified=True,
        similarity_score=best_score,
        message=f"Attendance marked as '{target_status.replace('_', ' ').title()}' for {emp.full_name}.",
    )


def save_verified_attendance(
    db: Session,
    *,
    user: User,
    emp: Employee,
    gi_id: int,
    dept_id: int,
    target_status: str,
    reason: str,
    attendance_date: date | None = None,
    liveness_verified: bool = True,
) -> Attendance:
    """Persist a verified attendance record with immutable audit & activity logs."""
    now = datetime.now(timezone.utc)
    record = Attendance(
        employee_id=emp.id,
        department_id=dept_id,
        point_id=emp.point_id,
        marked_by_gi_id=gi_id,
        attendance_date=attendance_date or date.today(),
        marked_at=now,
        status=target_status,
        face_verified=True,
        liveness_verified=liveness_verified,
        is_offline_synced=False,
    )
    db.add(record)
    db.flush()
    db.add(
        AttendanceAuditLog(
            attendance_id=record.id,
            changed_by_user_id=user.id,
            action="marked_face_verified",
            old_status=None,
            new_status=target_status,
            reason=reason,
        )
    )
    log_activity(
        db,
        action="attendance_marked_verified",
        user=user,
        entity_type="attendance",
        entity_id=record.id,
        details={"employee_id": emp.employee_id, "status": target_status},
    )
    db.commit()
    db.refresh(record)
    return record


def correct_attendance_status(
    db: Session, *, actor: User, attendance_id: int, new_status: str, reason: str
) -> Attendance:
    """HOD-only audited correction preserving original status history."""
    record = db.get(Attendance, attendance_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Attendance record not found.")
    old_status = record.status
    if new_status == old_status:
        raise HTTPException(status_code=400, detail="New status matches the existing status.")

    # Preserve DB check constraint integrity: face_verified stays true if previously verified;
    # correcting absent -> present/half_day is disallowed without face verification.
    if new_status in ("present", "half_day") and not record.face_verified:
        raise HTTPException(
            status_code=400,
            detail="Cannot change an unverified Absent record to Present/Half Day without face verification.",
        )

    record.status = new_status
    db.add(
        AttendanceAuditLog(
            attendance_id=record.id,
            changed_by_user_id=actor.id,
            action="hod_correction",
            old_status=old_status,
            new_status=new_status,
            reason=reason.strip(),
        )
    )
    log_activity(
        db,
        action="attendance_corrected",
        user=actor,
        entity_type="attendance",
        entity_id=record.id,
        details={"old_status": old_status, "new_status": new_status},
    )
    if record.marked_by_gi_id:
        gi_obj = db.get(GI, record.marked_by_gi_id)
        if gi_obj and gi_obj.user_id and gi_obj.user_id != actor.id:
            db.add(
                Notification(
                    recipient_user_id=gi_obj.user_id,
                    title=f"Attendance Corrected ({record.attendance_date})",
                    message=f"Record #{record.id} changed from {old_status} to {new_status} by {actor.full_name}. Reason: {reason.strip()}",
                    category="attendance",
                    related_entity_type="attendance",
                    related_entity_id=str(record.id),
                )
            )
    db.commit()
    db.refresh(record)
    return record
