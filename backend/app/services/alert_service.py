"""Role-scoped Emergency Alert System service (Part 15).

Visibility & Authorization:
    - HOD: views all alerts across active/non-archived departments; can create and update status.
    - ZI:  views alerts for points allocated to their zone; can create and update status within zone.
    - GI:  views alerts from their assigned point; can raise alerts for their assigned point (read-only status).
"""

from datetime import datetime, timezone
import math
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Department,
    EmergencyAlert,
    GI,
    Notification,
    PointAllocation,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.alerts import (
    AlertOptionsResponse,
    AlertPointOption,
    AlertSummaryCounts,
    EmergencyAlertCreateRequest,
    EmergencyAlertItem,
    EmergencyAlertStatusRequest,
    PaginatedAlertsResponse,
)
from app.services.auth_service import log_activity
from app.services.employee_service import _resolve_scope


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def _scoped_point_ids(db: Session, role: str, sc_zi: int | None, sc_gi: int | None) -> list[int] | None:
    """Return None for HOD (unrestricted), or explicit point IDs for ZI/GI."""
    if role == "hod":
        return None
    stmt = select(PointAllocation.point_id).where(PointAllocation.is_active.is_(True))
    if role == "zi":
        stmt = stmt.where(PointAllocation.zi_id == sc_zi)
    elif role == "gi":
        stmt = stmt.where(PointAllocation.gi_id == sc_gi)
    return list(db.scalars(stmt).all())


def _to_alert_item(db: Session, alert: EmergencyAlert) -> EmergencyAlertItem:
    dept = db.get(Department, alert.department_id)
    pt = db.get(TrafficPoint, alert.point_id) if alert.point_id else None
    submitter = db.get(User, alert.submitted_by_user_id) if alert.submitted_by_user_id else None
    resolver = db.get(User, alert.resolved_by_user_id) if alert.resolved_by_user_id else None
    return EmergencyAlertItem(
        id=alert.id,
        department_id=alert.department_id,
        department_name=dept.name if dept else "",
        point_id=alert.point_id,
        point_code=pt.point_code if pt else None,
        point_name=pt.point_name if pt else None,
        title=alert.title,
        description=alert.description,
        priority=alert.priority,  # type: ignore[arg-type]
        status=alert.status,  # type: ignore[arg-type]
        submitted_by_user_id=alert.submitted_by_user_id,
        submitted_by_name=submitter.full_name if submitter else "Unknown",
        submitted_by_role=submitter.role if submitter else None,
        resolution_note=alert.resolution_note,
        resolved_by_name=resolver.full_name if resolver else None,
        resolved_at=alert.resolved_at,
        created_at=alert.created_at,
        updated_at=alert.updated_at,
    )


def get_alert_options(db: Session, *, user: User) -> AlertOptionsResponse:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    stmt = (
        select(TrafficPoint, Department)
        .join(Department, Department.id == TrafficPoint.department_id)
        .outerjoin(
            PointAllocation,
            (PointAllocation.point_id == TrafficPoint.id) & (PointAllocation.is_active.is_(True)),
        )
        .where(TrafficPoint.is_active.is_(True), Department.status != "archived")
    )
    if role == "zi":
        stmt = stmt.where(PointAllocation.zi_id == sc_zi)
    elif role == "gi":
        stmt = stmt.where(PointAllocation.gi_id == sc_gi)

    points = [
        AlertPointOption(
            point_id=pt.id,
            point_code=pt.point_code,
            point_name=pt.point_name,
            department_id=dept.id,
            department_name=dept.name,
        )
        for pt, dept in db.execute(stmt.order_by(TrafficPoint.id.asc())).all()
    ]
    return AlertOptionsResponse(
        role=role,
        can_create=True,
        can_update_status=role in ("hod", "zi"),
        points=points,
    )


def list_alerts(
    db: Session,
    *,
    user: User,
    search: str = "",
    priority: str = "",
    status_filter: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedAlertsResponse:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    allowed_points = _scoped_point_ids(db, role, sc_zi, sc_gi)

    scope_stmt = (
        select(EmergencyAlert)
        .join(Department, Department.id == EmergencyAlert.department_id)
        .where(Department.status != "archived")
    )
    if allowed_points is not None:
        if not allowed_points:
            empty_summary = AlertSummaryCounts(total=0, open=0, active=0, high_or_critical_open=0, resolved=0)
            return PaginatedAlertsResponse(items=[], summary=empty_summary, total=0, page=1, page_size=page_size, total_pages=1)
        scope_stmt = scope_stmt.where(EmergencyAlert.point_id.in_(allowed_points))

    # Summary computed over caller's full authorized scope before text/dropdown filters
    scope_subq = scope_stmt.subquery()
    all_scope_rows = db.execute(
        select(scope_subq.c.status, scope_subq.c.priority)
    ).all()
    summary = AlertSummaryCounts(
        total=len(all_scope_rows),
        open=sum(1 for st, _ in all_scope_rows if st == "open"),
        active=sum(1 for st, _ in all_scope_rows if st in ("acknowledged", "in_progress")),
        high_or_critical_open=sum(
            1 for st, pr in all_scope_rows if st != "resolved" and pr in ("high", "critical")
        ),
        resolved=sum(1 for st, _ in all_scope_rows if st == "resolved"),
    )

    filtered = scope_stmt.outerjoin(TrafficPoint, TrafficPoint.id == EmergencyAlert.point_id)
    if priority.strip().lower() in ("low", "medium", "high", "critical"):
        filtered = filtered.where(EmergencyAlert.priority == priority.strip().lower())
    if status_filter.strip().lower() in ("open", "acknowledged", "in_progress", "resolved"):
        filtered = filtered.where(EmergencyAlert.status == status_filter.strip().lower())
    if search.strip():
        like = f"%{search.strip()}%"
        filtered = filtered.where(
            or_(
                EmergencyAlert.title.ilike(like),
                EmergencyAlert.description.ilike(like),
                TrafficPoint.point_code.ilike(like),
                TrafficPoint.point_name.ilike(like),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(filtered.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.scalars(
        filtered.order_by(EmergencyAlert.created_at.desc(), EmergencyAlert.id.desc())
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
    ).all()

    return PaginatedAlertsResponse(
        items=[_to_alert_item(db, a) for a in rows],
        summary=summary,
        total=total,
        page=safe_page,
        page_size=safe_size,
        total_pages=total_pages,
    )


def create_alert(db: Session, *, user: User, payload: EmergencyAlertCreateRequest) -> EmergencyAlertItem:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    allowed_points = _scoped_point_ids(db, role, sc_zi, sc_gi)

    point_id = payload.point_id
    if role == "gi":
        if not allowed_points:
            raise HTTPException(status_code=400, detail="No traffic point is currently assigned to your GI account.")
        if point_id is not None and point_id not in allowed_points:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="GI can only raise emergency alerts for their assigned point.",
            )
        point_id = allowed_points[0]

    if point_id is None:
        raise HTTPException(status_code=400, detail="Select a traffic point for this emergency alert.")

    pt = db.get(TrafficPoint, point_id)
    if pt is None or not pt.is_active:
        raise HTTPException(status_code=404, detail="Active traffic point not found.")

    dept = db.get(Department, pt.department_id)
    if dept is None or dept.status == "archived":
        raise HTTPException(status_code=400, detail="Selected department is archived.")

    if allowed_points is not None and point_id not in allowed_points:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to raise an alert for this point.",
        )

    title = payload.title.strip()
    if len(title) < 3:
        raise HTTPException(status_code=400, detail="Alert title must be at least 3 characters.")

    alert = EmergencyAlert(
        department_id=pt.department_id,
        point_id=pt.id,
        submitted_by_user_id=user.id,
        title=title,
        description=payload.description.strip(),
        priority=payload.priority,
        status="open",
    )
    db.add(alert)
    db.flush()

    log_activity(
        db,
        action="emergency_alert_created",
        user=user,
        entity_type="emergency_alert",
        entity_id=str(alert.id),
        details={"point_code": pt.point_code, "priority": alert.priority, "title": alert.title},
    )

    # Notify HODs + assigned ZI/GI (excluding creator)
    recipients: set[int] = set(
        db.scalars(select(User.id).where(User.role == "hod", User.is_active.is_(True))).all()
    )
    alloc = db.scalar(
        select(PointAllocation).where(PointAllocation.point_id == pt.id, PointAllocation.is_active.is_(True))
    )
    if alloc:
        zi_obj = db.get(ZI, alloc.zi_id)
        gi_obj = db.get(GI, alloc.gi_id)
        if zi_obj and zi_obj.user_id:
            recipients.add(zi_obj.user_id)
        if gi_obj and gi_obj.user_id:
            recipients.add(gi_obj.user_id)
    recipients.discard(user.id)

    for uid in recipients:
        db.add(
            Notification(
                recipient_user_id=uid,
                title=f"[{alert.priority.upper()}] Alert at {pt.point_code}",
                message=f"{alert.title} — submitted by {user.full_name}.",
                category="emergency_alert",
                related_entity_type="emergency_alert",
                related_entity_id=str(alert.id),
            )
        )

    db.commit()
    db.refresh(alert)
    return _to_alert_item(db, alert)


def update_alert_status(
    db: Session,
    *,
    user: User,
    alert_id: int,
    payload: EmergencyAlertStatusRequest,
) -> EmergencyAlertItem:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    if role not in ("hod", "zi"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only HOD or ZI can update emergency alert status.",
        )

    alert = db.get(EmergencyAlert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="Emergency alert not found.")

    allowed_points = _scoped_point_ids(db, role, sc_zi, sc_gi)
    if allowed_points is not None and (alert.point_id is None or alert.point_id not in allowed_points):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to update alerts outside your zone.",
        )

    old_status = alert.status
    alert.status = payload.status
    if payload.resolution_note is not None:
        alert.resolution_note = payload.resolution_note.strip() or None
    if payload.status == "resolved":
        alert.resolved_by_user_id = user.id
        alert.resolved_at = datetime.now(timezone.utc)
    else:
        alert.resolved_by_user_id = None
        alert.resolved_at = None

    log_activity(
        db,
        action="emergency_alert_status_updated",
        user=user,
        entity_type="emergency_alert",
        entity_id=str(alert.id),
        details={"old_status": old_status, "new_status": alert.status},
    )

    if alert.submitted_by_user_id and alert.submitted_by_user_id != user.id:
        db.add(
            Notification(
                recipient_user_id=alert.submitted_by_user_id,
                title=f"Alert #{alert.id} marked {alert.status.replace('_', ' ').upper()}",
                message=f"'{alert.title}' updated by {user.full_name}.",
                category="emergency_alert",
                related_entity_type="emergency_alert",
                related_entity_id=str(alert.id),
            )
        )

    db.commit()
    db.refresh(alert)
    return _to_alert_item(db, alert)
