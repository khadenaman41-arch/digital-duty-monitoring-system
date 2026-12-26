"""Pydantic v2 schemas for the strictly isolated ZI Dashboard."""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field

AlertStatus = Literal["open", "acknowledged", "in_progress", "resolved"]


class ZiSummaryCards(BaseModel):
    total_assigned_gis: int
    total_assigned_points: int
    total_employees: int
    present_today: int
    absent_today: int
    half_day_today: int


class ZiOverviewResponse(BaseModel):
    zi_code: str
    zi_name: str
    zone_name: str
    department_name: str
    target_date: date
    summary: ZiSummaryCards


class ZiGiItem(BaseModel):
    id: int
    gi_code: str
    full_name: str
    contact_number: str | None = None
    login_id: str | None = None
    is_active: bool
    assigned_points: list[str]
    employee_count: int
    present_today: int
    absent_today: int
    half_day_today: int


class ZiGiCreateRequest(BaseModel):
    gi_code: str = Field(..., min_length=2, max_length=32)
    full_name: str = Field(..., min_length=2, max_length=120)
    contact_number: str | None = Field(default=None, max_length=15)
    login_id: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=10, max_length=1024)


class ZiGiUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_number: str | None = Field(default=None, max_length=15)
    is_active: bool | None = None
    login_id: str | None = Field(default=None, min_length=3, max_length=64)
    password: str | None = Field(default=None, min_length=10, max_length=1024)


class ZiPointItem(BaseModel):
    id: int
    point_code: str
    point_name: str
    address: str
    gi_name: str | None = None
    employee_count: int
    is_active: bool


class ZiEmployeeItem(BaseModel):
    id: int
    employee_id: str
    full_name: str
    contact_number: str
    alternate_contact_number: str | None = None
    designation: str
    gi_name: str | None = None
    point_code: str | None = None
    face_registration_status: str
    is_active: bool


class ZiEmployeeUpdateRequest(BaseModel):
    contact_number: str | None = Field(default=None, min_length=10, max_length=15)
    alternate_contact_number: str | None = Field(default=None, max_length=15)
    designation: str | None = Field(default=None, min_length=2, max_length=80)


class ZiAttendanceItem(BaseModel):
    id: int
    employee_code: str
    employee_name: str
    point_code: str | None = None
    gi_name: str | None = None
    attendance_date: date
    status: str
    face_verified: bool
    marked_at: datetime


class ZiAlertItem(BaseModel):
    id: int
    title: str
    description: str
    priority: str
    status: str
    point_code: str | None = None
    created_at: datetime


class ZiAlertStatusRequest(BaseModel):
    status: AlertStatus
    resolution_note: str = Field(default="", max_length=500)


class ZiReportCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    report_type: str = Field(default="zone_summary", min_length=2, max_length=40)
    period_start: date
    period_end: date
    file_format: Literal["pdf", "xlsx"] = "pdf"


class ZiReportItem(BaseModel):
    id: int
    title: str
    report_type: str
    period_start: date
    period_end: date
    file_format: str
    created_at: datetime
