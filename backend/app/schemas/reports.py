"""Pydantic v2 schemas for Attendance Management & Reports (Part 11)."""

from datetime import date
from typing import Literal
from pydantic import BaseModel

ReportPeriod = Literal["daily", "weekly", "monthly", "custom"]


class ReportRow(BaseModel):
    employee_id: str
    employee_name: str
    contact_number: str
    department: str
    point_id: str
    gi_name: str
    zi_name: str
    attendance_date: str
    attendance_status: str
    attendance_time: str


class ReportStats(BaseModel):
    total_employees: int
    total_records: int
    present: int
    absent: int
    half_day: int
    attendance_percentage: float


class AttendanceReportPreview(BaseModel):
    period: str
    start_date: date
    end_date: date
    stats: ReportStats
    rows: list[ReportRow]
