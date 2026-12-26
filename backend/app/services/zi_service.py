"""Strictly zone-isolated ZI service layer.

Every query resolves the caller's ZI record from `users.id -> zis.user_id`.
A ZI can never supply or override `zi_id` to view or mutate another zone's records.
"""

from datetime import date, datetime, timezone
import math
import re
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Attendance,
    Department,
    EmergencyAlert,
    Employee,
    GI,
    Notification,
    PointAllocation,
    Report,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.hod import PaginatedResponse
from app.schemas.zi import (
    ZiAlertItem,
    ZiAttendanceItem,
    ZiEmployeeItem,
    ZiGiItem,
    ZiOverviewResponse,
    ZiPointItem,
    ZiReportItem,
    ZiSummaryCards,
)
from app.services.auth_service import log_activity
from app.services.hod_service import _clean_code, _create_optional_login, _sync_officer_login

INDIAN_MOBILE_RE = re.compile(r"^(?:\+91)?[6-9]\d{9}$")


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def resolve_caller_zi(db: Session, user: User) -> tuple[ZI, Department]:
    zi = db.scalar(select(ZI).where(ZI.user_id == user.id))
    if zi is None or not zi.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No active ZI profile is linked to this account. Contact your HOD.",
        )
    dept = db.get(Department, zi.department_id)
    if dept is None or dept.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Assigned department is inactive or archived.",
        )
    return zi, dept


def _assigned_point_ids(db: Session, zi_id: int) -> list[int]:
    return list(
        db.scalars(
            select(PointAllocation.point_id).where(
                PointAllocation.zi_id == zi_id,
                PointAllocation.is_active.is_(True),
            )
        ).all()
    )


def get_zi_overview(db: Session, *, user: User, target_date: date | None = None) -> ZiOverviewResponse:
    zi, dept = resolve_caller_zi(db, user)
    day = target_date or date.today()

    gi_count = int(
        db.scalar(select(func.count(GI.id)).where(GI.zi_id == zi.id, GI.is_active.is_(True))) or 0
    )
    pt_count = int(
        db.scalar(
            select(func.count(PointAllocation.id)).where(
                PointAllocation.zi_id == zi.id,
                PointAllocation.is_active.is_(True),
            )
        )
        or 0
    )
    emp_ids_sub = select(Employee.id).where(Employee.zi_id == zi.id, Employee.is_active.is_(True))
    emp_count = int(
        db.scalar(select(func.count(Employee.id)).where(Employee.zi_id == zi.id, Employee.is_active.is_(True))) or 0
    )
    att_rows = db.execute(
        select(Attendance.status, func.count(Attendance.id))
        .where(Attendance.attendance_date == day, Attendance.employee_id.in_(emp_ids_sub))
        .group_by(Attendance.status)
    ).all()
    att_map = {s: int(c) for s, c in att_rows}

    return ZiOverviewResponse(
        zi_code=zi.zi_code,
        zi_name=zi.full_name,
        zone_name=zi.zone_name,
        department_name=dept.name,
        target_date=day,
        summary=ZiSummaryCards(
            total_assigned_gis=gi_count,
            total_assigned_points=pt_count,
            total_employees=emp_count,
            present_today=att_map.get("present", 0),
            absent_today=att_map.get("absent", 0),
            half_day_today=att_map.get("half_day", 0),
        ),
    )


def list_zi_gis(
    db: Session, *, user: User, search: str = "", page: int = 1, page_size: int = 10
) -> PaginatedResponse[ZiGiItem]:
    zi, _ = resolve_caller_zi(db, user)
    day = date.today()
    base = (
        select(GI, User.login_id)
        .outerjoin(User, User.id == GI.user_id)
        .where(GI.zi_id == zi.id)
    )
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(GI.gi_code.ilike(like), GI.full_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(base.order_by(GI.id).offset((safe_page - 1) * safe_size).limit(safe_size)).all()

    gi_ids = [g.id for g, _ in rows]
    pts_by_gi: dict[int, list[str]] = {}
    emp_counts: dict[int, int] = {}
    att_map: dict[tuple[int, str], int] = {}

    if gi_ids:
        for g_id, code in db.execute(
            select(PointAllocation.gi_id, TrafficPoint.point_code)
            .join(TrafficPoint, TrafficPoint.id == PointAllocation.point_id)
            .where(PointAllocation.zi_id == zi.id, PointAllocation.is_active.is_(True), PointAllocation.gi_id.in_(gi_ids))
            .order_by(TrafficPoint.point_code)
        ).all():
            pts_by_gi.setdefault(g_id, []).append(code)
        emp_counts = dict(
            db.execute(
                select(Employee.gi_id, func.count(Employee.id))
                .where(Employee.zi_id == zi.id, Employee.is_active.is_(True), Employee.gi_id.in_(gi_ids))
                .group_by(Employee.gi_id)
            ).all()
        )
        for g_id, st, cnt in db.execute(
            select(Attendance.marked_by_gi_id, Attendance.status, func.count(Attendance.id))
            .where(Attendance.attendance_date == day, Attendance.marked_by_gi_id.in_(gi_ids))
            .group_by(Attendance.marked_by_gi_id, Attendance.status)
        ).all():
            att_map[(g_id, st)] = int(cnt)

    items = [
        ZiGiItem(
            id=g.id,
            gi_code=g.gi_code,
            full_name=g.full_name,
            contact_number=g.contact_number,
            login_id=login_id,
            is_active=g.is_active,
            assigned_points=pts_by_gi.get(g.id, []),
            employee_count=int(emp_counts.get(g.id, 0)),
            present_today=att_map.get((g.id, "present"), 0),
            absent_today=att_map.get((g.id, "absent"), 0),
            half_day_today=att_map.get((g.id, "half_day"), 0),
        )
        for g, login_id in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_zi_gi(db: Session, *, user: User, payload) -> GI:
    """Create a GI strictly scoped to the caller ZI's department and zone with mandatory login."""
    zi, dept = resolve_caller_zi(db, user)
    clean_code = _clean_code(payload.gi_code, "GI code")
    if not (payload.login_id or "").strip() or not payload.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a GI.",
        )
    new_user = _create_optional_login(
        db,
        login_id=payload.login_id,
        password=payload.password,
        full_name=payload.full_name,
        role="gi",
        contact_number=payload.contact_number,
        actor=user,
    )
    if new_user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a GI.",
        )
    gi = GI(
        gi_code=clean_code,
        full_name=payload.full_name.strip(),
        department_id=dept.id,
        zi_id=zi.id,
        contact_number=payload.contact_number.strip() if payload.contact_number else None,
        user_id=new_user.id,
        is_active=True,
    )
    db.add(gi)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="GI code already exists.") from exc
    log_activity(
        db,
        action="zi_gi_created",
        user=user,
        entity_type="gi",
        entity_id=gi.id,
        details={"code": clean_code, "zi_id": zi.id},
    )
    db.commit()
    db.refresh(gi)
    return gi


def update_zi_gi(db: Session, *, user: User, gi_id: int, payload) -> GI:
    """Update a GI owned by the caller ZI, including Login ID / Password updates."""
    zi, _ = resolve_caller_zi(db, user)
    gi = db.get(GI, gi_id)
    if gi is None or gi.zi_id != zi.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify this GI.",
        )
    if payload.full_name is not None:
        gi.full_name = payload.full_name.strip()
    if payload.contact_number is not None:
        gi.contact_number = payload.contact_number.strip() or None
    if payload.is_active is not None:
        gi.is_active = bool(payload.is_active)
        if gi.user_id:
            linked = db.get(User, gi.user_id)
            if linked:
                linked.is_active = bool(payload.is_active)
    _sync_officer_login(
        db,
        officer=gi,
        role="gi",
        login_id=payload.login_id,
        password=payload.password,
        actor=user,
    )
    if gi.user_id:
        linked = db.get(User, gi.user_id)
        if linked:
            linked.full_name = gi.full_name
            linked.contact_number = gi.contact_number
    log_activity(
        db,
        action="zi_gi_updated",
        user=user,
        entity_type="gi",
        entity_id=gi.id,
        details={"is_active": gi.is_active},
    )
    db.commit()
    db.refresh(gi)
    return gi


def list_zi_points(
    db: Session, *, user: User, search: str = "", page: int = 1, page_size: int = 15
) -> PaginatedResponse[ZiPointItem]:
    zi, _ = resolve_caller_zi(db, user)
    base = (
        select(TrafficPoint, GI.full_name)
        .join(PointAllocation, PointAllocation.point_id == TrafficPoint.id)
        .outerjoin(GI, GI.id == PointAllocation.gi_id)
        .where(PointAllocation.zi_id == zi.id, PointAllocation.is_active.is_(True))
    )
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(TrafficPoint.point_code.ilike(like), TrafficPoint.point_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(TrafficPoint.id).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()

    emp_counts = dict(
        db.execute(
            select(Employee.point_id, func.count(Employee.id))
            .where(Employee.zi_id == zi.id, Employee.is_active.is_(True))
            .group_by(Employee.point_id)
        ).all()
    )
    items = [
        ZiPointItem(
            id=pt.id,
            point_code=pt.point_code,
            point_name=pt.point_name,
            address=pt.address,
            gi_name=gi_name,
            employee_count=int(emp_counts.get(pt.id, 0)),
            is_active=pt.is_active,
        )
        for pt, gi_name in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def list_zi_employees(
    db: Session, *, user: User, search: str = "", page: int = 1, page_size: int = 15
) -> PaginatedResponse[ZiEmployeeItem]:
    zi, _ = resolve_caller_zi(db, user)
    base = (
        select(Employee, GI.full_name, TrafficPoint.point_code)
        .outerjoin(GI, GI.id == Employee.gi_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Employee.point_id)
        .where(Employee.zi_id == zi.id)
    )
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(
            or_(
                Employee.employee_id.ilike(like),
                Employee.full_name.ilike(like),
                Employee.contact_number.ilike(like),
            )
        )
    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(Employee.full_name).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()
    items = [
        ZiEmployeeItem(
            id=e.id,
            employee_id=e.employee_id,
            full_name=e.full_name,
            contact_number=e.contact_number,
            alternate_contact_number=e.alternate_contact_number,
            designation=e.designation,
            gi_name=g_name,
            point_code=p_code,
            face_registration_status=e.face_registration_status,
            is_active=e.is_active,
        )
        for e, g_name, p_code in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def update_zi_employee(db: Session, *, user: User, employee_pk: int, payload) -> Employee:
    zi, _ = resolve_caller_zi(db, user)
    emp = db.get(Employee, employee_pk)
    if emp is None or emp.zi_id != zi.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify this employee.",
        )
    history = list(emp.contact_number_history or [])
    if payload.contact_number is not None:
        cleaned = payload.contact_number.strip().replace(" ", "")
        if not INDIAN_MOBILE_RE.fullmatch(cleaned):
            raise HTTPException(status_code=400, detail="Enter a valid Indian mobile number.")
        if cleaned != emp.contact_number:
            history.append(
                {
                    "old": emp.contact_number,
                    "new": cleaned,
                    "changed_by": user.login_id,
                    "changed_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            emp.contact_number = cleaned
            emp.contact_number_history = history
    if payload.alternate_contact_number is not None:
        alt = payload.alternate_contact_number.strip().replace(" ", "")
        if alt and not INDIAN_MOBILE_RE.fullmatch(alt):
            raise HTTPException(status_code=400, detail="Alternate mobile number is invalid.")
        emp.alternate_contact_number = alt or None
    if payload.designation is not None:
        emp.designation = payload.designation.strip()

    log_activity(
        db,
        action="zi_employee_updated",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": emp.employee_id},
    )
    db.commit()
    db.refresh(emp)
    return emp


def list_zi_attendance(
    db: Session,
    *,
    user: User,
    target_date: date | None = None,
    status_filter: str | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[ZiAttendanceItem]:
    zi, _ = resolve_caller_zi(db, user)
    base = (
        select(Attendance, Employee.employee_id, Employee.full_name, TrafficPoint.point_code, GI.full_name)
        .join(Employee, Employee.id == Attendance.employee_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Attendance.point_id)
        .outerjoin(GI, GI.id == Attendance.marked_by_gi_id)
        .where(Employee.zi_id == zi.id)
    )
    if target_date is not None:
        base = base.where(Attendance.attendance_date == target_date)
    if status_filter in ("present", "absent", "half_day"):
        base = base.where(Attendance.status == status_filter)
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(Employee.employee_id.ilike(like), Employee.full_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(Attendance.attendance_date.desc(), Attendance.marked_at.desc())
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
    ).all()
    items = [
        ZiAttendanceItem(
            id=a.id,
            employee_code=ec,
            employee_name=en,
            point_code=pc,
            gi_name=gn,
            attendance_date=a.attendance_date,
            status=a.status,
            face_verified=a.face_verified,
            marked_at=a.marked_at,
        )
        for a, ec, en, pc, gn in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def list_zi_alerts(db: Session, *, user: User) -> list[ZiAlertItem]:
    zi, _ = resolve_caller_zi(db, user)
    pt_ids = _assigned_point_ids(db, zi.id)
    if not pt_ids:
        return []
    rows = db.execute(
        select(EmergencyAlert, TrafficPoint.point_code)
        .outerjoin(TrafficPoint, TrafficPoint.id == EmergencyAlert.point_id)
        .where(EmergencyAlert.point_id.in_(pt_ids))
        .order_by(EmergencyAlert.created_at.desc())
        .limit(100)
    ).all()
    return [
        ZiAlertItem(
            id=a.id,
            title=a.title,
            description=a.description,
            priority=a.priority,
            status=a.status,
            point_code=pc,
            created_at=a.created_at,
        )
        for a, pc in rows
    ]


def update_zi_alert_status(
    db: Session, *, user: User, alert_id: int, new_status: str, resolution_note: str
) -> EmergencyAlert:
    zi, _ = resolve_caller_zi(db, user)
    pt_ids = set(_assigned_point_ids(db, zi.id))
    alert = db.get(EmergencyAlert, alert_id)
    if alert is None or alert.point_id not in pt_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to update this alert.",
        )
    alert.status = new_status
    if resolution_note.strip():
        alert.resolution_note = resolution_note.strip()
    if new_status == "resolved":
        alert.resolved_by_user_id = user.id
        alert.resolved_at = datetime.now(timezone.utc)
    log_activity(
        db,
        action="zi_alert_status_updated",
        user=user,
        entity_type="emergency_alert",
        entity_id=alert.id,
        details={"status": new_status},
    )
    db.commit()
    db.refresh(alert)
    return alert


def list_zi_reports(db: Session, *, user: User) -> list[ZiReportItem]:
    zi, _ = resolve_caller_zi(db, user)
    rows = db.scalars(
        select(Report).where(Report.zi_id == zi.id).order_by(Report.created_at.desc()).limit(50)
    ).all()
    return [
        ZiReportItem(
            id=r.id,
            title=r.title,
            report_type=r.report_type,
            period_start=r.period_start,
            period_end=r.period_end,
            file_format=r.file_format,
            created_at=r.created_at,
        )
        for r in rows
    ]


def submit_zi_report(db: Session, *, user: User, payload) -> Report:
    zi, dept = resolve_caller_zi(db, user)
    if payload.period_start > payload.period_end:
        raise HTTPException(status_code=400, detail="Report start date must be on or before end date.")
    rep = Report(
        title=payload.title.strip(),
        report_type=payload.report_type.strip(),
        period_start=payload.period_start,
        period_end=payload.period_end,
        file_format=payload.file_format,
        storage_path="",
        department_id=dept.id,
        zi_id=zi.id,
        submitted_by_user_id=user.id,
    )
    db.add(rep)
    db.flush()
    log_activity(
        db,
        action="zi_report_submitted",
        user=user,
        entity_type="report",
        entity_id=rep.id,
        details={"format": rep.file_format},
    )
    for hod_uid in db.scalars(select(User.id).where(User.role == "hod", User.is_active.is_(True))).all():
        if hod_uid != user.id:
            db.add(
                Notification(
                    recipient_user_id=hod_uid,
                    title=f"Report Submitted: {rep.title[:80]}",
                    message=f"ZI {zi.full_name} submitted a {rep.file_format.upper()} report ({rep.period_start} to {rep.period_end}).",
                    category="report",
                    related_entity_type="report",
                    related_entity_id=str(rep.id),
                )
            )
    db.commit()
    db.refresh(rep)
    return rep
