"""Pydantic v2 schemas for Staff Transfer Management (Part 14)."""

from datetime import date, datetime
from pydantic import BaseModel, Field


class TransferEmployeeOption(BaseModel):
    id: int
    employee_id: str
    full_name: str
    designation: str
    department_id: int
    department_name: str
    zi_id: int | None = None
    zi_name: str | None = None
    gi_id: int | None = None
    gi_name: str | None = None
    point_id: int | None = None
    point_code: str | None = None
    point_name: str | None = None


class TransferPointOption(BaseModel):
    point_id: int
    point_code: str
    point_name: str
    department_id: int
    department_name: str
    zi_id: int
    zi_name: str
    gi_id: int
    gi_name: str


class TransferOptionsResponse(BaseModel):
    can_transfer: bool
    role: str
    employees: list[TransferEmployeeOption]
    destination_points: list[TransferPointOption]


class StaffTransferCreateRequest(BaseModel):
    employee_pk: int = Field(..., ge=1)
    to_point_id: int = Field(..., ge=1)
    transfer_date: date
    reason: str = Field(..., min_length=5, max_length=500)


class StaffTransferItem(BaseModel):
    id: int
    employee_pk: int
    employee_code: str
    employee_name: str
    from_department_name: str | None = None
    to_department_name: str
    from_zi_name: str | None = None
    to_zi_name: str | None = None
    from_gi_name: str | None = None
    to_gi_name: str | None = None
    from_point_code: str | None = None
    from_point_name: str | None = None
    to_point_code: str | None = None
    to_point_name: str | None = None
    transfer_date: date
    reason: str
    transferred_by_name: str | None = None
    created_at: datetime


class PaginatedTransfersResponse(BaseModel):
    items: list[StaffTransferItem]
    total: int
    page: int
    page_size: int
    total_pages: int
