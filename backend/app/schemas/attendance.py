"""Pydantic v2 schemas for Face-Verified Attendance & Audit Corrections (Part 10)."""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field

VerifiedAttendanceStatus = Literal["present", "half_day"]
AllAttendanceStatus = Literal["present", "absent", "half_day"]
TurnDirection = Literal["left", "right", "any"]


class VerifyMarkAttendanceRequest(BaseModel):
    employee_pk: int
    status: VerifiedAttendanceStatus
    challenge_direction: TurnDirection = "any"
    images_base64: list[str] = Field(..., min_length=3, max_length=5)


class VerifyMarkAttendanceResponse(BaseModel):
    attendance_id: int
    employee_pk: int
    employee_id: str
    attendance_date: date
    marked_at: datetime
    status: VerifiedAttendanceStatus
    face_verified: bool
    liveness_verified: bool
    similarity_score: float
    message: str


class AttendanceCorrectionRequest(BaseModel):
    new_status: AllAttendanceStatus
    reason: str = Field(..., min_length=5, max_length=400)
