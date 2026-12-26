"""Face registration, consent, duplicate check, re-registration, and deletion service."""

from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Employee, EmployeeFaceEmbedding, User
from app.schemas.faces import FaceRegisterResponse, FaceStatusResponse
from app.services import face_engine
from app.services.auth_service import log_activity
from app.services.employee_service import _assert_employee_in_scope


def get_face_status(db: Session, *, user: User, employee_pk: int) -> FaceStatusResponse:
    emp = _assert_employee_in_scope(db, user, employee_pk)
    rows = db.scalars(
        select(EmployeeFaceEmbedding).where(
            EmployeeFaceEmbedding.employee_id == emp.id,
            EmployeeFaceEmbedding.is_active.is_(True),
        )
    ).all()
    first = rows[0] if rows else None
    return FaceStatusResponse(
        employee_pk=emp.id,
        employee_id=emp.employee_id,
        face_registration_status=emp.face_registration_status,
        active_samples=len(rows),
        consent_recorded_at=emp.face_consent_at,
        encryption_version=first.encryption_version if first else None,
        model_name=first.model_name if first else None,
    )


def register_employee_faces(
    db: Session,
    *,
    user: User,
    employee_pk: int,
    images_base64: list[str],
    consent_confirmed: bool,
    confirm_reregister: bool,
) -> FaceRegisterResponse:
    emp = _assert_employee_in_scope(db, user, employee_pk)
    if not consent_confirmed:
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
    if existing_count > 0 and not confirm_reregister:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This employee already has registered face embeddings. Explicit confirmation is required to re-register.",
        )

    threshold = get_settings().face_match_threshold
    extracted = []
    quality_scores: list[float] = []

    for idx, img_b64 in enumerate(images_base64, start=1):
        try:
            frame = face_engine.decode_base64_image(img_b64)
            _, embedding, q_score = face_engine.detect_and_extract_single_face(frame)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Sample {idx}: {exc}",
            ) from exc
        except RuntimeError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc

        if extracted:
            same_score = face_engine.cosine_similarity(extracted[0], embedding)
            if same_score < threshold:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Sample {idx} does not appear to match Sample 1. Keep the same person centered.",
                )
        extracted.append(embedding)
        quality_scores.append(q_score)

    # Duplicate check against all other employees' active encrypted embeddings
    other_rows = db.execute(
        select(Employee.employee_id, EmployeeFaceEmbedding.embedding_ciphertext)
        .join(Employee, Employee.id == EmployeeFaceEmbedding.employee_id)
        .where(
            EmployeeFaceEmbedding.employee_id != emp.id,
            EmployeeFaceEmbedding.is_active.is_(True),
            Employee.is_active.is_(True),
        )
    ).all()
    for other_code, other_cipher in other_rows:
        try:
            other_emb = face_engine.decrypt_embedding(other_cipher)
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        for sample_emb in extracted:
            if face_engine.cosine_similarity(sample_emb, other_emb) >= threshold:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"This face appears to already be registered under Employee ID '{other_code}'.",
                )

    now = datetime.now(timezone.utc)
    if existing_count > 0:
        db.execute(
            delete(EmployeeFaceEmbedding).where(EmployeeFaceEmbedding.employee_id == emp.id)
        )

    try:
        for sample_idx, (sample_emb, q_score) in enumerate(zip(extracted, quality_scores), start=1):
            db.add(
                EmployeeFaceEmbedding(
                    employee_id=emp.id,
                    sample_index=sample_idx,
                    embedding_ciphertext=face_engine.encrypt_embedding(sample_emb),
                    encryption_version=face_engine.ENCRYPTION_VERSION,
                    model_name=face_engine.MODEL_LABEL,
                    quality_score=q_score,
                    consent_recorded_at=now,
                    captured_by_user_id=user.id,
                    is_active=True,
                )
            )
    except RuntimeError as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    emp.face_registration_status = "registered"
    emp.face_consent_at = now
    log_activity(
        db,
        action="face_reregistered" if existing_count > 0 else "face_registered",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": emp.employee_id, "samples_saved": len(extracted)},
    )
    db.commit()

    return FaceRegisterResponse(
        employee_pk=emp.id,
        employee_id=emp.employee_id,
        samples_saved=len(extracted),
        face_registration_status=emp.face_registration_status,
        quality_scores=quality_scores,
        message=f"Saved {len(extracted)} encrypted face embedding(s) for '{emp.employee_id}'.",
    )


def revoke_employee_faces(db: Session, *, user: User, employee_pk: int) -> int:
    emp = _assert_employee_in_scope(db, user, employee_pk)
    result = db.execute(
        delete(EmployeeFaceEmbedding).where(EmployeeFaceEmbedding.employee_id == emp.id)
    )
    removed = int(result.rowcount or 0)
    emp.face_registration_status = "revoked"
    emp.face_consent_at = None
    log_activity(
        db,
        action="face_data_revoked",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": emp.employee_id, "removed_samples": removed},
    )
    db.commit()
    return removed
