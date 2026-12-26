"""Pydantic v2 schemas for Interactive Department Point Map (Part 13)."""

from pydantic import BaseModel, Field


class MapPointItem(BaseModel):
    id: int
    point_code: str
    point_name: str
    department_name: str
    zone_name: str | None = None
    zi_code: str | None = None
    zi_login_id: str | None = None
    zi_name: str | None = None
    gi_code: str | None = None
    gi_login_id: str | None = None
    gi_name: str | None = None
    address: str
    latitude: float | None = None
    longitude: float | None = None
    configured: bool
    is_assigned_to_me: bool = True
    can_edit: bool = True
    employee_count: int = 0


class MapPointUpdateRequest(BaseModel):
    address: str | None = Field(default=None, max_length=255)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
