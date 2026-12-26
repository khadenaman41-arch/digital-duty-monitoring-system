"""Pydantic v2 schemas for Emergency Alert System (Part 15)."""

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

AlertPriority = Literal["low", "medium", "high", "critical"]
AlertStatus = Literal["open", "acknowledged", "in_progress", "resolved"]


class AlertPointOption(BaseModel):
    point_id: int
    point_code: str
    point_name: str
    department_id: int
    department_name: str


class AlertOptionsResponse(BaseModel):
    role: str
    can_create: bool
    can_update_status: bool
    points: list[AlertPointOption]


class EmergencyAlertCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=140)
    description: str = Field(default="", max_length=2000)
    priority: AlertPriority = "high"
    point_id: int | None = Field(default=None, ge=1)


class EmergencyAlertStatusRequest(BaseModel):
    status: AlertStatus
    resolution_note: str | None = Field(default=None, max_length=1000)


class EmergencyAlertItem(BaseModel):
    id: int
    department_id: int
    department_name: str
    point_id: int | None = None
    point_code: str | None = None
    point_name: str | None = None
    title: str
    description: str
    priority: AlertPriority
    status: AlertStatus
    submitted_by_user_id: int | None = None
    submitted_by_name: str
    submitted_by_role: str | None = None
    resolution_note: str | None = None
    resolved_by_name: str | None = None
    resolved_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class AlertSummaryCounts(BaseModel):
    total: int
    open: int
    active: int
    high_or_critical_open: int
    resolved: int


class PaginatedAlertsResponse(BaseModel):
    items: list[EmergencyAlertItem]
    summary: AlertSummaryCounts
    total: int
    page: int
    page_size: int
    total_pages: int
