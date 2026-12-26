"""Pydantic v2 schemas for HOD Department Overview, CRUD, Allocations, and Archiving."""

from datetime import date, datetime
from typing import Generic, Literal, TypeVar
from pydantic import BaseModel, Field

T = TypeVar("T")

DeptStatus = Literal["active", "inactive", "archived"]
AttendanceStatus = Literal["present", "absent", "half_day"]


class PaginatedResponse(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int
    total_pages: int


class DepartmentCard(BaseModel):
    id: int
    code: str
    name: str
    description: str
    status: DeptStatus
    is_active: bool
    archived_at: datetime | None = None
    total_zis: int
    total_gis: int
    total_points: int
    total_employees: int
    present_today: int
    absent_today: int
    half_day_today: int
    created_at: datetime
    updated_at: datetime


class HodSummaryCards(BaseModel):
    total_departments: int
    total_zis: int
    total_gis: int
    total_points: int
    total_employees: int
    present_today: int
    absent_today: int
    half_day_today: int


class HodOverviewResponse(BaseModel):
    target_date: date
    summary: HodSummaryCards
    departments: list[DepartmentCard]


class DepartmentCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    name: str = Field(..., min_length=2, max_length=120)
    description: str = Field(default="", max_length=500)


class DepartmentUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None


class DepartmentImpactResponse(BaseModel):
    department_id: int
    code: str
    name: str
    zis: int
    gis: int
    points: int
    employees: int
    attendance_records: int
    alerts: int
    warning: str


class ZiItem(BaseModel):
    id: int
    zi_code: str
    full_name: str
    department_id: int
    department_name: str
    zone_name: str
    contact_number: str | None = None
    login_id: str | None = None
    is_active: bool
    assigned_points: int
    assigned_gis: int


class ZiCreateRequest(BaseModel):
    zi_code: str = Field(..., min_length=2, max_length=32)
    full_name: str = Field(..., min_length=2, max_length=120)
    department_id: int
    zone_name: str = Field(default="", max_length=120)
    contact_number: str | None = Field(default=None, max_length=15)
    login_id: str | None = Field(default=None, min_length=3, max_length=64)
    password: str | None = Field(default=None, min_length=10, max_length=1024)


class ZiUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    zone_name: str | None = Field(default=None, max_length=120)
    contact_number: str | None = Field(default=None, max_length=15)
    is_active: bool | None = None
    login_id: str | None = Field(default=None, min_length=3, max_length=64)
    password: str | None = Field(default=None, min_length=10, max_length=1024)


class GiItem(BaseModel):
    id: int
    gi_code: str
    full_name: str
    department_id: int
    department_name: str
    zi_id: int | None = None
    zi_name: str | None = None
    contact_number: str | None = None
    login_id: str | None = None
    is_active: bool
    assigned_points: list[str]
    employee_count: int


class GiCreateRequest(BaseModel):
    gi_code: str = Field(..., min_length=2, max_length=32)
    full_name: str = Field(..., min_length=2, max_length=120)
    department_id: int
    zi_id: int | None = None
    contact_number: str | None = Field(default=None, max_length=15)
    login_id: str | None = Field(default=None, min_length=3, max_length=64)
    password: str | None = Field(default=None, min_length=10, max_length=1024)


class GiUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    zi_id: int | None = None
    contact_number: str | None = Field(default=None, max_length=15)
    is_active: bool | None = None
    login_id: str | None = Field(default=None, min_length=3, max_length=64)
    password: str | None = Field(default=None, min_length=10, max_length=1024)


class PointItem(BaseModel):
    id: int
    department_id: int
    department_name: str
    point_code: str
    point_name: str
    address: str
    latitude: float | None = None
    longitude: float | None = None
    is_active: bool
    zi_id: int | None = None
    zi_name: str | None = None
    gi_id: int | None = None
    gi_name: str | None = None
    employee_count: int


class PointCreateRequest(BaseModel):
    department_id: int
    point_code: str = Field(..., min_length=1, max_length=32)
    point_name: str = Field(..., min_length=2, max_length=120)
    address: str = Field(default="", max_length=255)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    zi_id: int | None = None
    gi_id: int | None = None


class PointUpdateRequest(BaseModel):
    point_name: str | None = Field(default=None, min_length=2, max_length=120)
    address: str | None = Field(default=None, max_length=255)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    is_active: bool | None = None


class AllocationUpdateRequest(BaseModel):
    point_id: int
    zi_id: int
    gi_id: int


class EmployeeSummaryItem(BaseModel):
    id: int
    employee_id: str
    full_name: str
    contact_number: str
    designation: str
    department_name: str
    zi_name: str | None = None
    gi_name: str | None = None
    point_code: str | None = None
    face_registration_status: str
    is_active: bool


class AttendanceSummaryItem(BaseModel):
    id: int
    employee_code: str
    employee_name: str
    department_name: str
    point_code: str | None = None
    gi_name: str | None = None
    attendance_date: date
    status: AttendanceStatus
    face_verified: bool
    marked_at: datetime
