"""Face-verified attendance & audited correction API routes (Part 10)."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.attendance import (
    AttendanceCorrectionRequest,
    VerifyMarkAttendanceRequest,
    VerifyMarkAttendanceResponse,
)
from app.schemas.auth import MessageResponse
from app.services import attendance_service

router = APIRouter(prefix="/attendance", tags=["Face Attendance"])


@router.post("/verify-mark", response_model=VerifyMarkAttendanceResponse, status_code=status.HTTP_201_CREATED)
def verify_mark(
    payload: VerifyMarkAttendanceRequest,
    user: User = Depends(require_roles("gi")),
    db: Session = Depends(get_db),
) -> VerifyMarkAttendanceResponse:
    return attendance_service.verify_and_mark_attendance(
        db,
        user=user,
        employee_pk=payload.employee_pk,
        target_status=payload.status,
        challenge_direction=payload.challenge_direction,
        images_base64=payload.images_base64,
    )


@router.patch("/{attendance_id}/correct", response_model=MessageResponse)
def correct_attendance(
    attendance_id: int,
    payload: AttendanceCorrectionRequest,
    user: User = Depends(require_roles("hod")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    rec = attendance_service.correct_attendance_status(
        db,
        actor=user,
        attendance_id=attendance_id,
        new_status=payload.new_status,
        reason=payload.reason,
    )
    return MessageResponse(message=f"Attendance #{rec.id} updated to '{rec.status}' with audit record.")
