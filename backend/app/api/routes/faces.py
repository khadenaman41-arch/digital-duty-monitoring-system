"""Face Registration & Biometric Management API routes (Part 9)."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.auth import MessageResponse
from app.schemas.faces import FaceRegisterRequest, FaceRegisterResponse, FaceStatusResponse
from app.services import face_service

router = APIRouter(prefix="/faces", tags=["Face Registration"])
authorized_staff = require_roles("hod", "zi", "gi")


@router.get("/status/{employee_pk}", response_model=FaceStatusResponse)
def face_status(
    employee_pk: int,
    user: User = Depends(authorized_staff),
    db: Session = Depends(get_db),
) -> FaceStatusResponse:
    return face_service.get_face_status(db, user=user, employee_pk=employee_pk)


@router.post("/register", response_model=FaceRegisterResponse, status_code=status.HTTP_201_CREATED)
def register_faces(
    payload: FaceRegisterRequest,
    user: User = Depends(authorized_staff),
    db: Session = Depends(get_db),
) -> FaceRegisterResponse:
    return face_service.register_employee_faces(
        db,
        user=user,
        employee_pk=payload.employee_pk,
        images_base64=payload.images_base64,
        consent_confirmed=payload.consent_confirmed,
        confirm_reregister=payload.confirm_reregister,
    )


@router.delete("/{employee_pk}", response_model=MessageResponse)
def revoke_faces(
    employee_pk: int,
    user: User = Depends(authorized_staff),
    db: Session = Depends(get_db),
) -> MessageResponse:
    removed = face_service.revoke_employee_faces(db, user=user, employee_pk=employee_pk)
    return MessageResponse(message=f"Revoked consent and removed {removed} encrypted face sample(s).")
