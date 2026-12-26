"""Pydantic v2 schemas for Charts & GI Performance Dashboard (Part 12 — real DB data only)."""

from pydantic import BaseModel


class LabelCountPoint(BaseModel):
    label: str
    count: int


class StatusBreakdown(BaseModel):
    name: str
    value: int


class DailyTrendPoint(BaseModel):
    date: str
    present: int
    absent: int
    half_day: int


class DeptAttendanceBar(BaseModel):
    department: str
    present: int
    absent: int
    half_day: int


class GiPerformanceRow(BaseModel):
    gi_id: int
    gi_code: str
    gi_name: str
    zi_name: str
    assigned_points: str
    employee_count: int
    marked_today: int
    marked_last_7_days: int
    present_7d: int
    absent_7d: int
    half_day_7d: int
    reports_submitted: int


class ChartsDashboardResponse(BaseModel):
    zi_point_distribution: list[LabelCountPoint]
    gi_point_allocation: list[LabelCountPoint]
    status_distribution: list[StatusBreakdown]
    seven_day_trend: list[DailyTrendPoint]
    department_overview: list[DeptAttendanceBar]
    gi_performance: list[GiPerformanceRow]
