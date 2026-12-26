"""Pydantic v2 schemas for Face Registration & Biometric Status (Part 9).

SECURITY: Raw face embeddings are NEVER included in any request or response schema.
"""

from datetime import datetime
from pydantic import BaseModel, Field


class FaceRegisterRequest(BaseModel):
    employee_pk: int
    consent_confirmed: bool = False
    confirm_reregister: bool = False
    images_base64: list[str] = Field(..., min_length=3, max_length=5)


class FaceRegisterResponse(BaseModel):
    employee_pk: int
    employee_id: str
    samples_saved: int
    face_registration_status: str
    quality_scores: list[float]
    message: str


class FaceStatusResponse(BaseModel):
    employee_pk: int
    employee_id: str
    face_registration_status: str
    active_samples: int
    consent_recorded_at: datetime | None = None
    encryption_version: str | None = None
    model_name: str | None = None
