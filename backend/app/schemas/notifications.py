"""Pydantic v2 schemas for Notifications and Activity Logs (Part 17)."""

from datetime import datetime
from pydantic import BaseModel


class NotificationItem(BaseModel):
    id: int
    title: str
    message: str
    category: str
    related_entity_type: str | None = None
    related_entity_id: str | None = None
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime


class PaginatedNotificationsResponse(BaseModel):
    items: list[NotificationItem]
    unread_count: int
    total: int
    page: int
    page_size: int
    total_pages: int


class UnreadCountResponse(BaseModel):
    unread_count: int


class ActivityLogItem(BaseModel):
    id: int
    user_id: int | None = None
    user_login_id: str | None = None
    user_name: str | None = None
    user_role: str
    action: str
    entity_type: str | None = None
    entity_id: str | None = None
    details_json: dict
    created_at: datetime


class PaginatedActivityLogsResponse(BaseModel):
    items: list[ActivityLogItem]
    total: int
    page: int
    page_size: int
    total_pages: int
