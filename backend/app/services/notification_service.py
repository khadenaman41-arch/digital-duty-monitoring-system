"""Role-scoped Notifications & immutable Activity Logs service (Part 17)."""

from datetime import datetime, timezone
import math
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.models import ActivityLog, GI, Notification, User, ZI
from app.schemas.notifications import (
    ActivityLogItem,
    NotificationItem,
    PaginatedActivityLogsResponse,
    PaginatedNotificationsResponse,
)
from app.services.employee_service import _resolve_scope


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def create_notification(
    db: Session,
    *,
    recipient_user_ids: set[int] | list[int],
    title: str,
    message: str,
    category: str = "system",
    related_entity_type: str | None = None,
    related_entity_id: str | int | None = None,
    exclude_user_id: int | None = None,
) -> int:
    """Insert deduplicated notifications safely (caller commits transaction)."""
    unique_ids = {int(uid) for uid in recipient_user_ids if uid}
    if exclude_user_id:
        unique_ids.discard(int(exclude_user_id))
    rel_id = str(related_entity_id) if related_entity_id is not None else None
    for uid in unique_ids:
        db.add(
            Notification(
                recipient_user_id=uid,
                title=title[:140],
                message=message,
                category=category[:40],
                related_entity_type=related_entity_type,
                related_entity_id=rel_id,
            )
        )
    return len(unique_ids)


def get_unread_count(db: Session, *, user: User) -> int:
    return int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.recipient_user_id == user.id,
                Notification.is_read.is_(False),
            )
        )
        or 0
    )


def list_notifications(
    db: Session,
    *,
    user: User,
    category: str = "",
    unread_only: bool = False,
    page: int = 1,
    page_size: int = 20,
) -> PaginatedNotificationsResponse:
    base = select(Notification).where(Notification.recipient_user_id == user.id)
    if category.strip():
        base = base.where(Notification.category == category.strip().lower())
    if unread_only:
        base = base.where(Notification.is_read.is_(False))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.scalars(
        base.order_by(Notification.created_at.desc(), Notification.id.desc())
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
    ).all()

    return PaginatedNotificationsResponse(
        items=[
            NotificationItem(
                id=n.id,
                title=n.title,
                message=n.message,
                category=n.category,
                related_entity_type=n.related_entity_type,
                related_entity_id=n.related_entity_id,
                is_read=n.is_read,
                read_at=n.read_at,
                created_at=n.created_at,
            )
            for n in rows
        ],
        unread_count=get_unread_count(db, user=user),
        total=total,
        page=safe_page,
        page_size=safe_size,
        total_pages=total_pages,
    )


def mark_notification_read(db: Session, *, user: User, notification_id: int) -> NotificationItem:
    notif = db.get(Notification, notification_id)
    if notif is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if notif.recipient_user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access this notification.",
        )
    if not notif.is_read:
        notif.is_read = True
        notif.read_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(notif)
    return NotificationItem(
        id=notif.id,
        title=notif.title,
        message=notif.message,
        category=notif.category,
        related_entity_type=notif.related_entity_type,
        related_entity_id=notif.related_entity_id,
        is_read=notif.is_read,
        read_at=notif.read_at,
        created_at=notif.created_at,
    )


def mark_all_notifications_read(db: Session, *, user: User) -> int:
    now = datetime.now(timezone.utc)
    result = db.execute(
        update(Notification)
        .where(
            Notification.recipient_user_id == user.id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True, read_at=now)
    )
    db.commit()
    return int(result.rowcount or 0)


def list_activity_logs(
    db: Session,
    *,
    user: User,
    search: str = "",
    role_filter: str = "",
    entity_type: str = "",
    page: int = 1,
    page_size: int = 20,
) -> PaginatedActivityLogsResponse:
    role, _, sc_zi, _ = _resolve_scope(db, user)

    base = select(ActivityLog, User.login_id, User.full_name).outerjoin(
        User, User.id == ActivityLog.user_id
    )

    if role == "zi":
        zone_gi_user_ids = [
            uid
            for uid in db.scalars(
                select(GI.user_id).where(GI.zi_id == sc_zi, GI.user_id.is_not(None))
            ).all()
            if uid is not None
        ]
        allowed_uids = [user.id, *zone_gi_user_ids]
        base = base.where(ActivityLog.user_id.in_(allowed_uids))
    elif role == "gi":
        base = base.where(ActivityLog.user_id == user.id)

    if role_filter.strip().lower() in ("hod", "zi", "gi", "system"):
        base = base.where(ActivityLog.user_role == role_filter.strip().lower())
    if entity_type.strip():
        base = base.where(ActivityLog.entity_type == entity_type.strip().lower())
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(
            or_(
                ActivityLog.action.ilike(like),
                ActivityLog.entity_type.ilike(like),
                ActivityLog.entity_id.ilike(like),
                User.login_id.ilike(like),
                User.full_name.ilike(like),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
    ).all()

    return PaginatedActivityLogsResponse(
        items=[
            ActivityLogItem(
                id=ev.id,
                user_id=ev.user_id,
                user_login_id=u_login,
                user_name=u_name,
                user_role=ev.user_role,
                action=ev.action,
                entity_type=ev.entity_type,
                entity_id=ev.entity_id,
                details_json=ev.details_json if isinstance(ev.details_json, dict) else {},
                created_at=ev.created_at,
            )
            for ev, u_login, u_name in rows
        ],
        total=total,
        page=safe_page,
        page_size=safe_size,
        total_pages=total_pages,
    )
