"""Pydantic v2 schemas for Offline Attendance Sync (Part 16).

SECURITY: Client payloads NEVER include `face_verified` or `liveness_verified`.
For `present` and `half_day`, the server strictly executes real YuNet/SFace
verification and head-turn liveness checks before accepting the record.
"""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field

OfflineStatus = Literal["absent", "present", "half_day"]
SyncOutcome = Literal["synced", "duplicate_ignored", "conflict", "rejected", "unauthorized"]


class OfflineAttendanceItem(BaseModel):
    idempotency_key: str = Field(..., min_length=8, max_length=128)
    employee_pk: int = Field(..., ge=1)
    attendance_date: date
    status: OfflineStatus
    reason: str = Field(default="", max_length=500)
    challenge_direction: Literal["any", "left", "right"] = "any"
    images_base64: list[str] | None = Field(default=None, max_length=5)


class OfflineSyncRequest(BaseModel):
    items: list[OfflineAttendanceItem] = Field(..., min_length=1, max_length=100)


class OfflineSyncItemResult(BaseModel):
    idempotency_key: str
    employee_pk: int
    employee_code: str | None = None
    attendance_date: date
    outcome: SyncOutcome
    attendance_id: int | None = None
    status: OfflineStatus | None = None
    face_verified: bool = False
    liveness_verified: bool = False
    message: str


class OfflineSyncResponse(BaseModel):
    processed: int
    synced: int
    duplicates: int
    conflicts: int
    rejected: int
    results: list[OfflineSyncItemResult]


class OfflineStatusResponse(BaseModel):
    online: bool = True
    server_time: datetime
    offline_synced_total: int
    gi_name: str
    point_code: str | None = None
