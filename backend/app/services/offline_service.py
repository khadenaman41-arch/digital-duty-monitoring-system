"""Offline attendance synchronization service (Part 16).

Security guarantees:
    - Requires authenticated GI role; every record is checked against caller's assigned `gi_id`.
    - Idempotency key prevents duplicate insertion on flaky reconnect retries.
    - Existing (employee_id, attendance_date) row with a different key produces a `conflict`
      (never silently overwrites).
    - `present` / `half_day` ALWAYS require real server-side SFace match + head-turn liveness.
"""

from datetime import datetime, timezone
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Attendance,
    AttendanceAuditLog,
    Employee,
    EmployeeFaceEmbedding,
    TrafficPoint,
    User,
)
from app.schemas.offline import (
    OfflineAttendanceItem,
    OfflineStatusResponse,
    OfflineSyncItemResult,
    OfflineSyncResponse,
)
from app.services import face_engine
from app.services.auth_service import log_activity
from app.services.gi_service import resolve_caller_gi


def get_offline_status(db: Session, *, user: User) -> OfflineStatusResponse:
    gi, _, point = resolve_caller_gi(db, user)
    synced_count = int(
        db.scalar(
            select(func.count(Attendance.id)).where(
                Attendance.marked_by_gi_id == gi.id,
                Attendance.is_offline_synced.is_(True),
            )
        )
        or 0
    )
    return OfflineStatusResponse(
        online=True,
        server_time=datetime.now(timezone.utc),
        offline_synced_total=synced_count,
        gi_name=gi.full_name,
        point_code=point.point_code if isinstance(point, TrafficPoint) else None,
    )


def _process_single_item(
    db: Session,
    *,
    user: User,
    gi_id: int,
    dept_id: int,
    item: OfflineAttendanceItem,
) -> OfflineSyncItemResult:
    key = item.idempotency_key.strip()

    # 1. Idempotency check (safe retry of an already-synced offline item)
    by_key = db.scalar(select(Attendance).where(Attendance.idempotency_key == key))
    if by_key is not None:
        if by_key.marked_by_gi_id != gi_id:
            return OfflineSyncItemResult(
                idempotency_key=key,
                employee_pk=item.employee_pk,
                attendance_date=item.attendance_date,
                outcome="unauthorized",
                message="Idempotency key belongs to another GI account.",
            )
        emp_ref = db.get(Employee, by_key.employee_id)
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=item.employee_pk,
            employee_code=emp_ref.employee_id if emp_ref else None,
            attendance_date=by_key.attendance_date,
            outcome="duplicate_ignored",
            attendance_id=by_key.id,
            status=by_key.status,  # type: ignore[arg-type]
            face_verified=by_key.face_verified,
            liveness_verified=by_key.liveness_verified,
            message="Already synchronized previously (duplicate safely ignored).",
        )

    # 2. Authorization & employee scope check
    emp = db.get(Employee, item.employee_pk)
    if emp is None or not emp.is_active or emp.gi_id != gi_id:
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=item.employee_pk,
            employee_code=emp.employee_id if emp else None,
            attendance_date=item.attendance_date,
            outcome="unauthorized",
            message="Not authorized to sync attendance for this employee.",
        )

    # 3. Conflict check (attendance already exists for this employee + date)
    existing = db.scalar(
        select(Attendance).where(
            Attendance.employee_id == emp.id,
            Attendance.attendance_date == item.attendance_date,
        )
    )
    if existing is not None:
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="conflict",
            attendance_id=existing.id,
            status=existing.status,  # type: ignore[arg-type]
            face_verified=existing.face_verified,
            liveness_verified=existing.liveness_verified,
            message=(
                f"Conflict: attendance already marked as '{existing.status}' "
                f"on {item.attendance_date}. Existing record was preserved."
            ),
        )

    now = datetime.now(timezone.utc)

    # 4. Absent (allowed without face verification, explicitly marked unverified)
    if item.status == "absent":
        rec = Attendance(
            employee_id=emp.id,
            department_id=dept_id,
            point_id=emp.point_id,
            marked_by_gi_id=gi_id,
            attendance_date=item.attendance_date,
            marked_at=now,
            status="absent",
            face_verified=False,
            liveness_verified=False,
            is_offline_synced=True,
            idempotency_key=key,
        )
        db.add(rec)
        db.flush()
        db.add(
            AttendanceAuditLog(
                attendance_id=rec.id,
                changed_by_user_id=user.id,
                action="offline_synced_absent",
                old_status=None,
                new_status="absent",
                reason=(item.reason or "Synced offline absent mark by assigned GI.").strip(),
            )
        )
        log_activity(
            db,
            action="offline_attendance_synced",
            user=user,
            entity_type="attendance",
            entity_id=str(rec.id),
            details={"employee_id": emp.employee_id, "status": "absent", "date": str(item.attendance_date)},
        )
        db.commit()
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="synced",
            attendance_id=rec.id,
            status="absent",
            face_verified=False,
            liveness_verified=False,
            message=f"Offline Absent synced for {emp.full_name}.",
        )

    # 5. Present / Half Day MUST pass real server-side face verification + liveness
    if not item.images_base64 or len(item.images_base64) < 3:
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="rejected",
            status=item.status,
            face_verified=False,
            liveness_verified=False,
            message=(
                "Rejected: Present/Half Day cannot bypass face verification. "
                "3 live liveness frames are required."
            ),
        )

    stored_rows = db.scalars(
        select(EmployeeFaceEmbedding).where(
            EmployeeFaceEmbedding.employee_id == emp.id,
            EmployeeFaceEmbedding.is_active.is_(True),
        )
    ).all()
    if not stored_rows:
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="rejected",
            status=item.status,
            message="Rejected: No registered face embeddings found for this employee.",
        )

    faces = []
    live_embeddings = []
    for idx, img_b64 in enumerate(item.images_base64, start=1):
        try:
            frame = face_engine.decode_base64_image(img_b64)
            face_box, emb, _ = face_engine.detect_and_extract_single_face(frame)
        except ValueError as exc:
            return OfflineSyncItemResult(
                idempotency_key=key,
                employee_pk=emp.id,
                employee_code=emp.employee_id,
                attendance_date=item.attendance_date,
                outcome="rejected",
                status=item.status,
                message=f"Rejected (Frame {idx}): {exc}",
            )
        except RuntimeError as exc:
            return OfflineSyncItemResult(
                idempotency_key=key,
                employee_pk=emp.id,
                employee_code=emp.employee_id,
                attendance_date=item.attendance_date,
                outcome="rejected",
                status=item.status,
                message=f"Face verification service unavailable: {exc}",
            )
        faces.append(face_box)
        live_embeddings.append(emb)

    liveness_ok, liveness_msg = face_engine.verify_head_turn_liveness(
        faces, expected_direction=item.challenge_direction
    )
    if not liveness_ok:
        log_activity(
            db,
            action="offline_attendance_liveness_failed",
            user=user,
            entity_type="employee",
            entity_id=str(emp.id),
            details={"employee_id": emp.employee_id, "date": str(item.attendance_date)},
        )
        db.commit()
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="rejected",
            status=item.status,
            face_verified=False,
            liveness_verified=False,
            message=f"Rejected (liveness failed): {liveness_msg}",
        )

    try:
        stored_embeddings = [face_engine.decrypt_embedding(r.embedding_ciphertext) for r in stored_rows]
    except RuntimeError as exc:
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="rejected",
            status=item.status,
            message=f"Biometric decrypt error: {exc}",
        )

    threshold = get_settings().face_match_threshold
    center_live = [live_embeddings[0], live_embeddings[-1]]
    min_center_score = min(
        max(face_engine.cosine_similarity(live_emb, s_emb) for s_emb in stored_embeddings)
        for live_emb in center_live
    )
    if min_center_score < threshold:
        log_activity(
            db,
            action="offline_attendance_face_mismatch",
            user=user,
            entity_type="employee",
            entity_id=str(emp.id),
            details={"employee_id": emp.employee_id, "date": str(item.attendance_date)},
        )
        db.commit()
        return OfflineSyncItemResult(
            idempotency_key=key,
            employee_pk=emp.id,
            employee_code=emp.employee_id,
            attendance_date=item.attendance_date,
            outcome="rejected",
            status=item.status,
            face_verified=False,
            liveness_verified=False,
            message="Rejected: live face did not match registered employee embeddings.",
        )

    rec = Attendance(
        employee_id=emp.id,
        department_id=dept_id,
        point_id=emp.point_id,
        marked_by_gi_id=gi_id,
        attendance_date=item.attendance_date,
        marked_at=now,
        status=item.status,
        face_verified=True,
        liveness_verified=True,
        is_offline_synced=True,
        idempotency_key=key,
    )
    db.add(rec)
    db.flush()
    db.add(
        AttendanceAuditLog(
            attendance_id=rec.id,
            changed_by_user_id=user.id,
            action="offline_synced_face_verified",
            old_status=None,
            new_status=item.status,
            reason="Offline queued frames verified server-side via SFace + head-turn liveness.",
        )
    )
    log_activity(
        db,
        action="offline_attendance_synced",
        user=user,
        entity_type="attendance",
        entity_id=str(rec.id),
        details={
            "employee_id": emp.employee_id,
            "status": item.status,
            "date": str(item.attendance_date),
            "face_verified": True,
        },
    )
    db.commit()
    return OfflineSyncItemResult(
        idempotency_key=key,
        employee_pk=emp.id,
        employee_code=emp.employee_id,
        attendance_date=item.attendance_date,
        outcome="synced",
        attendance_id=rec.id,
        status=item.status,
        face_verified=True,
        liveness_verified=True,
        message=f"Verified & synced '{item.status.replace('_', ' ')}' for {emp.full_name}.",
    )


def sync_offline_attendance(
    db: Session,
    *,
    user: User,
    items: list[OfflineAttendanceItem],
) -> OfflineSyncResponse:
    gi, dept, _ = resolve_caller_gi(db, user)
    results: list[OfflineSyncItemResult] = []
    synced = duplicates = conflicts = rejected = 0

    for item in items:
        res = _process_single_item(db, user=user, gi_id=gi.id, dept_id=dept.id, item=item)
        results.append(res)
        if res.outcome == "synced":
            synced += 1
        elif res.outcome == "duplicate_ignored":
            duplicates += 1
        elif res.outcome == "conflict":
            conflicts += 1
        else:
            rejected += 1

    return OfflineSyncResponse(
        processed=len(results),
        synced=synced,
        duplicates=duplicates,
        conflicts=conflicts,
        rejected=rejected,
        results=results,
    )
