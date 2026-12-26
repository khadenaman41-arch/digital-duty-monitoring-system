"""Strictly GI/point-isolated service layer.

Resolves the caller's GI record exclusively from `users.id -> gis.user_id`.
No GI can read, edit, or mark attendance for another GI's employees or points.
Present and Half Day ALWAYS require real server-side face verification (Part 10).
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
    AttendanceAuditLog,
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
from app.schemas.gi import (
    GiAlertItem,
    GiAttendanceItem,
    GiEmployeeItem,
    GiOverviewResponse,
    GiReportItem,
    GiSummaryCards,
)
from app.services.auth_service import log_activity

INDIAN_MOBILE_RE = re.compile(r"^(?:\+91)?[6-9]\d{9}$")
EMP_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def resolve_caller_gi(db: Session, user: User) -> tuple[GI, Department, TrafficPoint | None]:
    gi = db.scalar(select(GI).where(GI.user_id == user.id))
    if gi is None or not gi.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No active GI profile is linked to this account. Contact your HOD.",
        )
    dept = db.get(Department, gi.department_id)
    if dept is None or dept.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Assigned department is inactive or archived.",
        )
    alloc = db.scalar(
        select(PointAllocation)
        .where(PointAllocation.gi_id == gi.id, PointAllocation.is_active.is_(True))
        .order_by(PointAllocation.id)
    )
    point = db.get(TrafficPoint, alloc.point_id) if alloc else None
    return gi, dept, point


def get_gi_overview(db: Session, *, user: User, target_date: date | None = None) -> GiOverviewResponse:
    gi, dept, point = resolve_caller_gi(db, user)
    day = target_date or date.today()
    zi = db.get(ZI, gi.zi_id) if gi.zi_id else None

    emp_ids_sub = select(Employee.id).where(Employee.gi_id == gi.id, Employee.is_active.is_(True))
    emp_count = int(
        db.scalar(select(func.count(Employee.id)).where(Employee.gi_id == gi.id, Employee.is_active.is_(True))) or 0
    )
    att_rows = db.execute(
        select(Attendance.status, func.count(Attendance.id))
        .where(Attendance.attendance_date == day, Attendance.employee_id.in_(emp_ids_sub))
        .group_by(Attendance.status)
    ).all()
    att_map = {s: int(c) for s, c in att_rows}

    return GiOverviewResponse(
        gi_code=gi.gi_code,
        gi_name=gi.full_name,
        department_name=dept.name,
        zi_name=zi.full_name if zi else None,
        target_date=day,
        summary=GiSummaryCards(
            total_employees=emp_count,
            present_today=att_map.get("present", 0),
            absent_today=att_map.get("absent", 0),
            half_day_today=att_map.get("half_day", 0),
            assigned_point_code=point.point_code if point else "Unassigned",
            assigned_point_name=point.point_name if point else "No point allocated yet",
        ),
    )


def list_gi_employees(
    db: Session, *, user: User, search: str = "", page: int = 1, page_size: int = 15
) -> PaginatedResponse[GiEmployeeItem]:
    gi, _, _ = resolve_caller_gi(db, user)
    today = date.today()
    base = (
        select(Employee, TrafficPoint.point_code)
        .outerjoin(TrafficPoint, TrafficPoint.id == Employee.point_id)
        .where(Employee.gi_id == gi.id)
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

    emp_ids = [e.id for e, _ in rows]
    today_map: dict[int, str] = {}
    if emp_ids:
        today_map = dict(
            db.execute(
                select(Attendance.employee_id, Attendance.status).where(
                    Attendance.attendance_date == today,
                    Attendance.employee_id.in_(emp_ids),
                )
            ).all()
        )

    items = [
        GiEmployeeItem(
            id=e.id,
            employee_id=e.employee_id,
            full_name=e.full_name,
            contact_number=e.contact_number,
            alternate_contact_number=e.alternate_contact_number,
            designation=e.designation,
            point_code=p_code,
            face_registration_status=e.face_registration_status,
            is_active=e.is_active,
            today_status=today_map.get(e.id),
        )
        for e, p_code in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_gi_employee(db: Session, *, user: User, payload) -> Employee:
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Mandatory face scan is required when registering a new employee. Use POST /api/v1/employees with face_images_base64 and consent_confirmed=true.",
    )


def update_gi_employee(db: Session, *, user: User, employee_pk: int, payload) -> Employee:
    gi, _, _ = resolve_caller_gi(db, user)
    emp = db.get(Employee, employee_pk)
    if emp is None or emp.gi_id != gi.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to modify this employee.",
        )
    if payload.full_name is not None:
        emp.full_name = payload.full_name.strip()
    if payload.contact_number is not None:
        cleaned = payload.contact_number.strip().replace(" ", "")
        if not INDIAN_MOBILE_RE.fullmatch(cleaned):
            raise HTTPException(status_code=400, detail="Enter a valid Indian mobile number.")
        if cleaned != emp.contact_number:
            history = list(emp.contact_number_history or [])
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
        action="gi_employee_updated",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": emp.employee_id},
    )
    db.commit()
    db.refresh(emp)
    return emp


def mark_absent(db: Session, *, user: User, employee_pk: int, attendance_date: date | None, reason: str) -> Attendance:
    """Allow authorized GI to mark Absent without camera; Present/Half Day require Part 10 face check."""
    gi, dept, _ = resolve_caller_gi(db, user)
    emp = db.get(Employee, employee_pk)
    if emp is None or emp.gi_id != gi.id or not emp.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to mark attendance for this employee.",
        )
    att_date = attendance_date or date.today()
    existing = db.scalar(
        select(Attendance).where(
            Attendance.employee_id == emp.id,
            Attendance.attendance_date == att_date,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Attendance for '{emp.employee_id}' on {att_date} is already marked as '{existing.status}'.",
        )

    rec = Attendance(
        employee_id=emp.id,
        department_id=dept.id,
        point_id=emp.point_id,
        marked_by_gi_id=gi.id,
        attendance_date=att_date,
        marked_at=datetime.now(timezone.utc),
        status="absent",
        face_verified=False,
        liveness_verified=False,
    )
    db.add(rec)
    db.flush()
    db.add(
        AttendanceAuditLog(
            attendance_id=rec.id,
            changed_by_user_id=user.id,
            action="marked_absent",
            old_status=None,
            new_status="absent",
            reason=(reason or "Marked absent by assigned GI").strip(),
        )
    )
    log_activity(
        db,
        action="gi_marked_absent",
        user=user,
        entity_type="attendance",
        entity_id=rec.id,
        details={"employee_id": emp.employee_id, "date": str(att_date)},
    )
    db.commit()
    db.refresh(rec)
    return rec


def list_gi_attendance(
    db: Session,
    *,
    user: User,
    target_date: date | None = None,
    status_filter: str | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[GiAttendanceItem]:
    gi, _, _ = resolve_caller_gi(db, user)
    base = (
        select(Attendance, Employee.employee_id, Employee.full_name, TrafficPoint.point_code)
        .join(Employee, Employee.id == Attendance.employee_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Attendance.point_id)
        .where(Employee.gi_id == gi.id)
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
        GiAttendanceItem(
            id=a.id,
            employee_code=ec,
            employee_name=en,
            point_code=pc,
            attendance_date=a.attendance_date,
            status=a.status,
            face_verified=a.face_verified,
            marked_at=a.marked_at,
        )
        for a, ec, en, pc in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def list_gi_alerts(db: Session, *, user: User) -> list[GiAlertItem]:
    gi, _, point = resolve_caller_gi(db, user)
    if point is None:
        return []
    rows = db.execute(
        select(EmergencyAlert, TrafficPoint.point_code)
        .outerjoin(TrafficPoint, TrafficPoint.id == EmergencyAlert.point_id)
        .where(EmergencyAlert.point_id == point.id)
        .order_by(EmergencyAlert.created_at.desc())
        .limit(50)
    ).all()
    return [
        GiAlertItem(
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


def create_gi_alert(db: Session, *, user: User, payload) -> EmergencyAlert:
    gi, dept, point = resolve_caller_gi(db, user)
    if point is None:
        raise HTTPException(status_code=400, detail="No point is assigned to your account yet.")
    alert = EmergencyAlert(
        department_id=dept.id,
        point_id=point.id,
        submitted_by_user_id=user.id,
        title=payload.title.strip(),
        description=(payload.description or "").strip(),
        priority=payload.priority,
        status="open",
    )
    db.add(alert)
    db.flush()
    log_activity(
        db,
        action="gi_alert_created",
        user=user,
        entity_type="emergency_alert",
        entity_id=alert.id,
        details={"point_code": point.point_code, "priority": alert.priority},
    )
    db.commit()
    db.refresh(alert)
    return alert


def list_gi_reports(db: Session, *, user: User) -> list[GiReportItem]:
    gi, _, _ = resolve_caller_gi(db, user)
    rows = db.scalars(
        select(Report).where(Report.gi_id == gi.id).order_by(Report.created_at.desc()).limit(50)
    ).all()
    return [
        GiReportItem(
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


def submit_gi_report(db: Session, *, user: User, payload) -> Report:
    gi, dept, _ = resolve_caller_gi(db, user)
    if payload.period_start > payload.period_end:
        raise HTTPException(status_code=400, detail="Start date must be on or before end date.")
    rep = Report(
        title=payload.title.strip(),
        report_type=payload.report_type.strip(),
        period_start=payload.period_start,
        period_end=payload.period_end,
        file_format=payload.file_format,
        storage_path="",
        department_id=dept.id,
        zi_id=gi.zi_id,
        gi_id=gi.id,
        submitted_by_user_id=user.id,
    )
    db.add(rep)
    db.flush()
    log_activity(
        db,
        action="gi_report_submitted",
        user=user,
        entity_type="report",
        entity_id=rep.id,
        details={"format": rep.file_format},
    )
    recips: set[int] = set(db.scalars(select(User.id).where(User.role == "hod", User.is_active.is_(True))).all())
    if gi.zi_id:
        zi_obj = db.get(ZI, gi.zi_id)
        if zi_obj and zi_obj.user_id:
            recips.add(zi_obj.user_id)
    recips.discard(user.id)
    for uid in recips:
        db.add(
            Notification(
                recipient_user_id=uid,
                title=f"Report Submitted: {rep.title[:80]}",
                message=f"GI {gi.full_name} submitted a {rep.file_format.upper()} report ({rep.period_start} to {rep.period_end}).",
                category="report",
                related_entity_type="report",
                related_entity_id=str(rep.id),
            )
        )
    db.commit()
    db.refresh(rep)
    return rep
