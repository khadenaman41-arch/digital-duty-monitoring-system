"""Notifications & Activity Logs API routes (Part 17 — role-scoped)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.notifications import (
    NotificationItem,
    PaginatedActivityLogsResponse,
    PaginatedNotificationsResponse,
    UnreadCountResponse,
)
from app.services import notification_service

router = APIRouter(tags=["Notifications & Activity Logs"])
all_staff = require_roles("hod", "zi", "gi")


@router.get("/notifications/unread-count", response_model=UnreadCountResponse)
def unread_count(
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> UnreadCountResponse:
    return UnreadCountResponse(unread_count=notification_service.get_unread_count(db, user=user))


@router.get("/notifications", response_model=PaginatedNotificationsResponse)
def list_notifications(
    category: str = Query(default=""),
    unread_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> PaginatedNotificationsResponse:
    return notification_service.list_notifications(
        db,
        user=user,
        category=category,
        unread_only=unread_only,
        page=page,
        page_size=page_size,
    )


@router.post("/notifications/{notification_id}/read", response_model=NotificationItem)
def mark_read(
    notification_id: int,
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> NotificationItem:
    return notification_service.mark_notification_read(db, user=user, notification_id=notification_id)


@router.post("/notifications/read-all")
def mark_all_read(
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    updated = notification_service.mark_all_notifications_read(db, user=user)
    return {"updated": updated}


@router.get("/activity-logs", response_model=PaginatedActivityLogsResponse)
def list_activity_logs(
    search: str = Query(default=""),
    role_filter: str = Query(default=""),
    entity_type: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> PaginatedActivityLogsResponse:
    return notification_service.list_activity_logs(
        db,
        user=user,
        search=search,
        role_filter=role_filter,
        entity_type=entity_type,
        page=page,
        page_size=page_size,
    )
