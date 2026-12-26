"""Pydantic v2 schemas for Employee Management & Contact Directory (Part 8)."""

from datetime import date, datetime
from pydantic import BaseModel, Field


class ContactChangeEntry(BaseModel):
    field: str = "contact_number"
    old: str | None = None
    new: str | None = None
    changed_by: str
    changed_at: str


class EmployeeDirectoryItem(BaseModel):
    id: int
    employee_id: str
    full_name: str
    contact_number: str
    alternate_contact_number: str | None = None
    designation: str
    joining_date: date | None = None
    department_id: int
    department_name: str
    zi_id: int | None = None
    zi_name: str | None = None
    gi_id: int | None = None
    gi_name: str | None = None
    point_id: int | None = None
    point_code: str | None = None
    face_registration_status: str
    is_active: bool
    contact_number_history: list[ContactChangeEntry] = []


class EmployeeCreatePayload(BaseModel):
    employee_id: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    contact_number: str = Field(..., min_length=10, max_length=15)
    alternate_contact_number: str | None = Field(default=None, max_length=15)
    designation: str = Field(default="Team Member", min_length=2, max_length=80)
    joining_date: date | None = None
    department_id: int | None = None
    zi_id: int | None = None
    gi_id: int | None = None
    point_id: int | None = None
    consent_confirmed: bool = False
    face_images_base64: list[str] = Field(default_factory=list, max_length=5)


class EmployeeUpdatePayload(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_number: str | None = Field(default=None, min_length=10, max_length=15)
    alternate_contact_number: str | None = Field(default=None, max_length=15)
    designation: str | None = Field(default=None, min_length=2, max_length=80)
    joining_date: date | None = None
    is_active: bool | None = None


class EmployeeHistoryResponse(BaseModel):
    employee: EmployeeDirectoryItem
    recent_attendance: list[dict]
    transfers: list[dict]
    activity_events: list[dict]


class FilterOption(BaseModel):
    id: int
    label: str


class DirectoryFilterOptions(BaseModel):
    departments: list[FilterOption]
    zis: list[FilterOption]
    gis: list[FilterOption]
    points: list[FilterOption]
    designations: list[str]
