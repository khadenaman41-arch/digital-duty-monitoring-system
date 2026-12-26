"""Pydantic v2 schemas for the strictly GI/point-isolated GI Dashboard."""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field

AlertPriority = Literal["low", "medium", "high", "critical"]


class GiSummaryCards(BaseModel):
    total_employees: int
    present_today: int
    absent_today: int
    half_day_today: int
    assigned_point_code: str
    assigned_point_name: str


class GiOverviewResponse(BaseModel):
    gi_code: str
    gi_name: str
    department_name: str
    zi_name: str | None = None
    target_date: date
    summary: GiSummaryCards


class GiEmployeeItem(BaseModel):
    id: int
    employee_id: str
    full_name: str
    contact_number: str
    alternate_contact_number: str | None = None
    designation: str
    point_code: str | None = None
    face_registration_status: str
    is_active: bool
    today_status: str | None = None


class GiEmployeeCreateRequest(BaseModel):
    employee_id: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    contact_number: str = Field(..., min_length=10, max_length=15)
    alternate_contact_number: str | None = Field(default=None, max_length=15)
    designation: str = Field(default="Team Member", min_length=2, max_length=80)
    joining_date: date | None = None


class GiEmployeeUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_number: str | None = Field(default=None, min_length=10, max_length=15)
    alternate_contact_number: str | None = Field(default=None, max_length=15)
    designation: str | None = Field(default=None, min_length=2, max_length=80)


class GiMarkAbsentRequest(BaseModel):
    employee_pk: int
    attendance_date: date | None = None
    reason: str = Field(default="", max_length=255)


class GiAttendanceItem(BaseModel):
    id: int
    employee_code: str
    employee_name: str
    point_code: str | None = None
    attendance_date: date
    status: str
    face_verified: bool
    marked_at: datetime


class GiAlertItem(BaseModel):
    id: int
    title: str
    description: str
    priority: str
    status: str
    point_code: str | None = None
    created_at: datetime


class GiAlertCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=140)
    description: str = Field(default="", max_length=1000)
    priority: AlertPriority = "high"


class GiReportItem(BaseModel):
    id: int
    title: str
    report_type: str
    period_start: date
    period_end: date
    file_format: str
    created_at: datetime


class GiReportCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    report_type: str = Field(default="point_summary", min_length=2, max_length=40)
    period_start: date
    period_end: date
    file_format: Literal["pdf", "xlsx"] = "pdf"
