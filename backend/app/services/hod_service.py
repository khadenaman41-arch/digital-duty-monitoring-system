"""HOD authority service layer: overview metrics, CRUD, allocations, safe archiving, pagination."""

from datetime import date, datetime, timezone
import math
import re
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password, validate_login_id, validate_password_strength
from app.models import (
    Attendance,
    Department,
    EmergencyAlert,
    Employee,
    GI,
    PointAllocation,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.hod import (
    AttendanceSummaryItem,
    DepartmentCard,
    DepartmentImpactResponse,
    EmployeeSummaryItem,
    GiItem,
    HodOverviewResponse,
    HodSummaryCards,
    PaginatedResponse,
    PointItem,
    ZiItem,
)
from app.services.auth_service import log_activity

CODE_PATTERN = re.compile(r"^[A-Z0-9_-]{1,32}$")


def _clean_code(value: str, label: str = "Code") -> str:
    cleaned = re.sub(r"\s+", "-", (value or "").strip().upper())
    if not CODE_PATTERN.fullmatch(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{label} must be uppercase letters, numbers, '-' or '_' (max 32 chars).",
        )
    return cleaned


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def _create_optional_login(
    db: Session,
    *,
    login_id: str | None,
    password: str | None,
    full_name: str,
    role: str,
    contact_number: str | None,
    actor: User,
) -> User | None:
    if not login_id and not password:
        return None
    if not login_id or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide both User ID and Password to create a login account, or leave both blank.",
        )
    try:
        clean_id = validate_login_id(login_id)
        validate_password_strength(password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if db.scalar(select(User.id).where(User.login_id == clean_id)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"User ID '{clean_id}' already exists.",
        )
    new_user = User(
        login_id=clean_id,
        full_name=full_name.strip(),
        password_hash=hash_password(password),
        role=role,
        contact_number=contact_number.strip() if contact_number else None,
        is_active=True,
    )
    db.add(new_user)
    db.flush()
    log_activity(
        db,
        action=f"{role}_login_created",
        user=actor,
        entity_type="user",
        entity_id=new_user.id,
        details={"login_id": clean_id},
    )
    return new_user


# ---------------------------------------------------------------------------
# Overview & Department Cards
# ---------------------------------------------------------------------------

def get_hod_overview(
    db: Session,
    *,
    target_date: date | None = None,
    include_archived: bool = False,
) -> HodOverviewResponse:
    day = target_date or date.today()
    stmt = select(Department).order_by(Department.id)
    if not include_archived:
        stmt = stmt.where(Department.status != "archived")
    depts = db.scalars(stmt).all()

    dept_cards: list[DepartmentCard] = []
    totals = {
        "total_departments": 0,
        "total_zis": 0,
        "total_gis": 0,
        "total_points": 0,
        "total_employees": 0,
        "present_today": 0,
        "absent_today": 0,
        "half_day_today": 0,
    }

    # Grouped SQL counts avoid N+1 loads for larger multi-department setups.
    zi_counts = dict(
        db.execute(
            select(ZI.department_id, func.count(ZI.id)).where(ZI.is_active.is_(True)).group_by(ZI.department_id)
        ).all()
    )
    gi_counts = dict(
        db.execute(
            select(GI.department_id, func.count(GI.id)).where(GI.is_active.is_(True)).group_by(GI.department_id)
        ).all()
    )
    pt_counts = dict(
        db.execute(
            select(TrafficPoint.department_id, func.count(TrafficPoint.id))
            .where(TrafficPoint.is_active.is_(True))
            .group_by(TrafficPoint.department_id)
        ).all()
    )
    emp_counts = dict(
        db.execute(
            select(Employee.department_id, func.count(Employee.id))
            .where(Employee.is_active.is_(True))
            .group_by(Employee.department_id)
        ).all()
    )
    att_rows = db.execute(
        select(Attendance.department_id, Attendance.status, func.count(Attendance.id))
        .where(Attendance.attendance_date == day)
        .group_by(Attendance.department_id, Attendance.status)
    ).all()
    att_map: dict[tuple[int, str], int] = {(d, s): int(c) for d, s, c in att_rows}

    for dept in depts:
        z_c = int(zi_counts.get(dept.id, 0))
        g_c = int(gi_counts.get(dept.id, 0))
        p_c = int(pt_counts.get(dept.id, 0))
        e_c = int(emp_counts.get(dept.id, 0))
        pr_c = att_map.get((dept.id, "present"), 0)
        ab_c = att_map.get((dept.id, "absent"), 0)
        hd_c = att_map.get((dept.id, "half_day"), 0)

        card = DepartmentCard(
            id=dept.id,
            code=dept.code,
            name=dept.name,
            description=dept.description,
            status=dept.status,  # type: ignore[arg-type]
            is_active=dept.is_active,
            archived_at=dept.archived_at,
            total_zis=z_c,
            total_gis=g_c,
            total_points=p_c,
            total_employees=e_c,
            present_today=pr_c,
            absent_today=ab_c,
            half_day_today=hd_c,
            created_at=dept.created_at,
            updated_at=dept.updated_at,
        )
        dept_cards.append(card)
        if dept.status != "archived":
            totals["total_departments"] += 1
            totals["total_zis"] += z_c
            totals["total_gis"] += g_c
            totals["total_points"] += p_c
            totals["total_employees"] += e_c
            totals["present_today"] += pr_c
            totals["absent_today"] += ab_c
            totals["half_day_today"] += hd_c

    return HodOverviewResponse(
        target_date=day,
        summary=HodSummaryCards(**totals),
        departments=dept_cards,
    )


def create_department(
    db: Session,
    *,
    actor: User,
    code: str,
    name: str,
    description: str,
) -> Department:
    clean_code = _clean_code(code, "Department code")
    clean_name = name.strip()
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Department name must be at least 2 characters.")
    dept = Department(
        code=clean_code,
        name=clean_name,
        description=(description or "").strip(),
        status="active",
        is_active=True,
    )
    db.add(dept)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A department with that code or name already exists.",
        ) from exc

    log_activity(
        db,
        action="department_created",
        user=actor,
        entity_type="department",
        entity_id=dept.id,
        details={"code": clean_code, "name": clean_name},
    )
    db.commit()
    db.refresh(dept)
    return dept


def update_department(
    db: Session,
    *,
    actor: User,
    department_id: int,
    name: str | None,
    description: str | None,
    is_active: bool | None,
) -> Department:
    dept = db.get(Department, department_id)
    if dept is None:
        raise HTTPException(status_code=404, detail="Department not found.")
    if dept.status == "archived":
        raise HTTPException(status_code=400, detail="Archived departments cannot be edited.")
    if name is not None:
        clean_name = name.strip()
        if len(clean_name) < 2:
            raise HTTPException(status_code=400, detail="Department name must be at least 2 characters.")
        dept.name = clean_name
    if description is not None:
        dept.description = description.strip()
    if is_active is not None:
        dept.is_active = bool(is_active)
        dept.status = "active" if is_active else "inactive"

    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Another department already uses that name.") from exc

    log_activity(
        db,
        action="department_updated",
        user=actor,
        entity_type="department",
        entity_id=dept.id,
        details={"status": dept.status},
    )
    db.commit()
    db.refresh(dept)
    return dept


def get_department_delete_impact(db: Session, department_id: int) -> DepartmentImpactResponse:
    dept = db.get(Department, department_id)
    if dept is None:
        raise HTTPException(status_code=404, detail="Department not found.")
    zis = int(db.scalar(select(func.count(ZI.id)).where(ZI.department_id == department_id)) or 0)
    gis = int(db.scalar(select(func.count(GI.id)).where(GI.department_id == department_id)) or 0)
    pts = int(
        db.scalar(select(func.count(TrafficPoint.id)).where(TrafficPoint.department_id == department_id))
        or 0
    )
    emps = int(db.scalar(select(func.count(Employee.id)).where(Employee.department_id == department_id)) or 0)
    atts = int(
        db.scalar(select(func.count(Attendance.id)).where(Attendance.department_id == department_id)) or 0
    )
    alerts = int(
        db.scalar(select(func.count(EmergencyAlert.id)).where(EmergencyAlert.department_id == department_id))
        or 0
    )
    warning = (
        f"Archiving '{dept.name}' hides it from active operations while safely preserving "
        f"historical records ({zis} ZIs, {gis} GIs, {pts} points, {emps} employees, "
        f"{atts} attendance rows, {alerts} alerts)."
    )
    return DepartmentImpactResponse(
        department_id=dept.id,
        code=dept.code,
        name=dept.name,
        zis=zis,
        gis=gis,
        points=pts,
        employees=emps,
        attendance_records=atts,
        alerts=alerts,
        warning=warning,
    )


def archive_department(db: Session, *, actor: User, department_id: int, confirmed_twice: bool) -> Department:
    """Safe deletion strategy: requires double confirmation and archives instead of destroying history."""
    if not confirmed_twice:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Double confirmation is required before deleting/archiving a department.",
        )
    dept = db.get(Department, department_id)
    if dept is None:
        raise HTTPException(status_code=404, detail="Department not found.")
    if dept.status == "archived":
        raise HTTPException(status_code=409, detail="Department is already archived.")

    impact = get_department_delete_impact(db, department_id)
    dept.status = "archived"
    dept.is_active = False
    dept.archived_at = datetime.now(timezone.utc)

    log_activity(
        db,
        action="department_archived_deleted",
        user=actor,
        entity_type="department",
        entity_id=dept.id,
        details={
            "code": dept.code,
            "preserved_zis": impact.zis,
            "preserved_gis": impact.gis,
            "preserved_points": impact.points,
            "preserved_employees": impact.employees,
            "preserved_attendance": impact.attendance_records,
        },
    )
    db.commit()
    db.refresh(dept)
    return dept


# ---------------------------------------------------------------------------
# ZIs CRUD
# ---------------------------------------------------------------------------

def list_zis(
    db: Session,
    *,
    department_id: int | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 10,
) -> PaginatedResponse[ZiItem]:
    base = (
        select(ZI, Department.name, User.login_id)
        .join(Department, Department.id == ZI.department_id)
        .outerjoin(User, User.id == ZI.user_id)
    )
    if department_id is not None:
        base = base.where(ZI.department_id == department_id)
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(ZI.zi_code.ilike(like), ZI.full_name.ilike(like), ZI.zone_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(ZI.id).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()

    pt_counts = dict(
        db.execute(
            select(PointAllocation.zi_id, func.count(PointAllocation.id))
            .where(PointAllocation.is_active.is_(True))
            .group_by(PointAllocation.zi_id)
        ).all()
    )
    gi_counts = dict(
        db.execute(
            select(GI.zi_id, func.count(GI.id)).where(GI.is_active.is_(True)).group_by(GI.zi_id)
        ).all()
    )

    items = [
        ZiItem(
            id=zi.id,
            zi_code=zi.zi_code,
            full_name=zi.full_name,
            department_id=zi.department_id,
            department_name=dept_name,
            zone_name=zi.zone_name,
            contact_number=zi.contact_number,
            login_id=login_id,
            is_active=zi.is_active,
            assigned_points=int(pt_counts.get(zi.id, 0)),
            assigned_gis=int(gi_counts.get(zi.id, 0)),
        )
        for zi, dept_name, login_id in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_zi(db: Session, *, actor: User, payload) -> ZI:
    dept = db.get(Department, payload.department_id)
    if not dept or dept.status == "archived":
        raise HTTPException(status_code=400, detail="Selected department is invalid or archived.")
    clean_code = _clean_code(payload.zi_code, "ZI code")
    if not (payload.login_id or "").strip() or not payload.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a ZI.",
        )
    user = _create_optional_login(
        db,
        login_id=payload.login_id,
        password=payload.password,
        full_name=payload.full_name,
        role="zi",
        contact_number=payload.contact_number,
        actor=actor,
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a ZI.",
        )
    zi = ZI(
        zi_code=clean_code,
        full_name=payload.full_name.strip(),
        department_id=dept.id,
        zone_name=(payload.zone_name or "").strip(),
        contact_number=payload.contact_number.strip() if payload.contact_number else None,
        user_id=user.id if user else None,
        is_active=True,
    )
    db.add(zi)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="ZI code already exists.") from exc
    log_activity(db, action="zi_created", user=actor, entity_type="zi", entity_id=zi.id, details={"code": clean_code})
    db.commit()
    db.refresh(zi)
    return zi


def _sync_officer_login(
    db: Session,
    *,
    officer: ZI | GI,
    role: str,
    login_id: str | None,
    password: str | None,
    actor: User,
) -> None:
    """Create a missing login account, update login_id, or reset password for an existing ZI/GI."""
    clean_input_id = (login_id or "").strip() or None
    has_password = bool(password)

    if officer.user_id is None:
        if not clean_input_id and not has_password:
            return
        new_user = _create_optional_login(
            db,
            login_id=clean_input_id,
            password=password,
            full_name=officer.full_name,
            role=role,
            contact_number=officer.contact_number,
            actor=actor,
        )
        if new_user:
            new_user.is_active = bool(officer.is_active)
            officer.user_id = new_user.id
        return

    linked = db.get(User, officer.user_id)
    if linked is None:
        return

    if clean_input_id and clean_input_id != linked.login_id:
        try:
            validated_id = validate_login_id(clean_input_id)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        if db.scalar(select(User.id).where(User.login_id == validated_id, User.id != linked.id)) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"User ID '{validated_id}' already exists.",
            )
        old_id = linked.login_id
        linked.login_id = validated_id
        log_activity(
            db,
            action=f"{role}_login_id_updated",
            user=actor,
            entity_type="user",
            entity_id=linked.id,
            details={"old_login_id": old_id, "new_login_id": validated_id},
        )

    if has_password and password is not None:
        try:
            validate_password_strength(password)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        linked.password_hash = hash_password(password)
        linked.failed_login_attempts = 0
        linked.locked_until = None
        log_activity(
            db,
            action=f"{role}_password_reset",
            user=actor,
            entity_type="user",
            entity_id=linked.id,
            details={"login_id": linked.login_id},
        )


def update_zi(db: Session, *, actor: User, zi_id: int, payload) -> ZI:
    zi = db.get(ZI, zi_id)
    if not zi:
        raise HTTPException(status_code=404, detail="ZI not found.")
    if payload.full_name is not None:
        zi.full_name = payload.full_name.strip()
    if payload.zone_name is not None:
        zi.zone_name = payload.zone_name.strip()
    if payload.contact_number is not None:
        zi.contact_number = payload.contact_number.strip() or None
    if payload.is_active is not None:
        zi.is_active = bool(payload.is_active)
        if zi.user_id:
            linked = db.get(User, zi.user_id)
            if linked:
                linked.is_active = bool(payload.is_active)
    _sync_officer_login(
        db,
        officer=zi,
        role="zi",
        login_id=payload.login_id,
        password=payload.password,
        actor=actor,
    )
    if zi.user_id:
        linked = db.get(User, zi.user_id)
        if linked:
            linked.full_name = zi.full_name
            linked.contact_number = zi.contact_number
    log_activity(db, action="zi_updated", user=actor, entity_type="zi", entity_id=zi.id, details={"is_active": zi.is_active})
    db.commit()
    db.refresh(zi)
    return zi


# ---------------------------------------------------------------------------
# GIs CRUD
# ---------------------------------------------------------------------------

def list_gis(
    db: Session,
    *,
    department_id: int | None = None,
    zi_id: int | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 10,
) -> PaginatedResponse[GiItem]:
    base = (
        select(GI, Department.name, ZI.full_name, User.login_id)
        .join(Department, Department.id == GI.department_id)
        .outerjoin(ZI, ZI.id == GI.zi_id)
        .outerjoin(User, User.id == GI.user_id)
    )
    if department_id is not None:
        base = base.where(GI.department_id == department_id)
    if zi_id is not None:
        base = base.where(GI.zi_id == zi_id)
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(GI.gi_code.ilike(like), GI.full_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(GI.id).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()

    alloc_rows = db.execute(
        select(PointAllocation.gi_id, TrafficPoint.point_code)
        .join(TrafficPoint, TrafficPoint.id == PointAllocation.point_id)
        .where(PointAllocation.is_active.is_(True))
        .order_by(TrafficPoint.point_code)
    ).all()
    points_by_gi: dict[int, list[str]] = {}
    for g_id, code in alloc_rows:
        points_by_gi.setdefault(g_id, []).append(code)

    emp_counts = dict(
        db.execute(
            select(Employee.gi_id, func.count(Employee.id))
            .where(Employee.is_active.is_(True))
            .group_by(Employee.gi_id)
        ).all()
    )

    items = [
        GiItem(
            id=gi.id,
            gi_code=gi.gi_code,
            full_name=gi.full_name,
            department_id=gi.department_id,
            department_name=dept_name,
            zi_id=gi.zi_id,
            zi_name=zi_name,
            contact_number=gi.contact_number,
            login_id=login_id,
            is_active=gi.is_active,
            assigned_points=points_by_gi.get(gi.id, []),
            employee_count=int(emp_counts.get(gi.id, 0)),
        )
        for gi, dept_name, zi_name, login_id in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_gi(db: Session, *, actor: User, payload) -> GI:
    dept = db.get(Department, payload.department_id)
    if not dept or dept.status == "archived":
        raise HTTPException(status_code=400, detail="Selected department is invalid or archived.")
    if payload.zi_id is not None:
        zi = db.get(ZI, payload.zi_id)
        if not zi or zi.department_id != dept.id:
            raise HTTPException(status_code=400, detail="Selected ZI does not belong to that department.")
    clean_code = _clean_code(payload.gi_code, "GI code")
    if not (payload.login_id or "").strip() or not payload.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a GI.",
        )
    user = _create_optional_login(
        db,
        login_id=payload.login_id,
        password=payload.password,
        full_name=payload.full_name,
        role="gi",
        contact_number=payload.contact_number,
        actor=actor,
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Login User ID and Password are required to create a GI.",
        )
    gi = GI(
        gi_code=clean_code,
        full_name=payload.full_name.strip(),
        department_id=dept.id,
        zi_id=payload.zi_id,
        contact_number=payload.contact_number.strip() if payload.contact_number else None,
        user_id=user.id if user else None,
        is_active=True,
    )
    db.add(gi)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="GI code already exists.") from exc
    log_activity(db, action="gi_created", user=actor, entity_type="gi", entity_id=gi.id, details={"code": clean_code})
    db.commit()
    db.refresh(gi)
    return gi


def update_gi(db: Session, *, actor: User, gi_id: int, payload) -> GI:
    gi = db.get(GI, gi_id)
    if not gi:
        raise HTTPException(status_code=404, detail="GI not found.")
    if payload.full_name is not None:
        gi.full_name = payload.full_name.strip()
    if payload.zi_id is not None:
        zi = db.get(ZI, payload.zi_id)
        if not zi or zi.department_id != gi.department_id:
            raise HTTPException(status_code=400, detail="Selected ZI does not belong to that department.")
        gi.zi_id = payload.zi_id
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
        actor=actor,
    )
    if gi.user_id:
        linked = db.get(User, gi.user_id)
        if linked:
            linked.full_name = gi.full_name
            linked.contact_number = gi.contact_number
    log_activity(db, action="gi_updated", user=actor, entity_type="gi", entity_id=gi.id, details={"is_active": gi.is_active})
    db.commit()
    db.refresh(gi)
    return gi


# ---------------------------------------------------------------------------
# Traffic Points & Allocations
# ---------------------------------------------------------------------------

def list_points(
    db: Session,
    *,
    department_id: int | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[PointItem]:
    base = (
        select(
            TrafficPoint,
            Department.name,
            PointAllocation.zi_id,
            ZI.full_name,
            PointAllocation.gi_id,
            GI.full_name,
        )
        .join(Department, Department.id == TrafficPoint.department_id)
        .outerjoin(
            PointAllocation,
            (PointAllocation.point_id == TrafficPoint.id) & (PointAllocation.is_active.is_(True)),
        )
        .outerjoin(ZI, ZI.id == PointAllocation.zi_id)
        .outerjoin(GI, GI.id == PointAllocation.gi_id)
    )
    if department_id is not None:
        base = base.where(TrafficPoint.department_id == department_id)
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(
            or_(
                TrafficPoint.point_code.ilike(like),
                TrafficPoint.point_name.ilike(like),
                TrafficPoint.address.ilike(like),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(TrafficPoint.id).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()

    emp_counts = dict(
        db.execute(
            select(Employee.point_id, func.count(Employee.id))
            .where(Employee.is_active.is_(True))
            .group_by(Employee.point_id)
        ).all()
    )

    items = [
        PointItem(
            id=pt.id,
            department_id=pt.department_id,
            department_name=dept_name,
            point_code=pt.point_code,
            point_name=pt.point_name,
            address=pt.address,
            latitude=pt.latitude,
            longitude=pt.longitude,
            is_active=pt.is_active,
            zi_id=zi_id,
            zi_name=zi_name,
            gi_id=gi_id,
            gi_name=gi_name,
            employee_count=int(emp_counts.get(pt.id, 0)),
        )
        for pt, dept_name, zi_id, zi_name, gi_id, gi_name in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_point(db: Session, *, actor: User, payload) -> TrafficPoint:
    dept = db.get(Department, payload.department_id)
    if not dept or dept.status == "archived":
        raise HTTPException(status_code=400, detail="Selected department is invalid or archived.")
    clean_code = _clean_code(payload.point_code, "Point code")
    pt = TrafficPoint(
        department_id=dept.id,
        point_code=clean_code,
        point_name=payload.point_name.strip(),
        address=(payload.address or "").strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_active=True,
    )
    db.add(pt)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="That point code already exists in this department.") from exc

    if payload.zi_id is not None and payload.gi_id is not None:
        _apply_allocation(db, actor=actor, point=pt, zi_id=payload.zi_id, gi_id=payload.gi_id)

    log_activity(
        db,
        action="point_created",
        user=actor,
        entity_type="traffic_point",
        entity_id=pt.id,
        details={"point_code": clean_code},
    )
    db.commit()
    db.refresh(pt)
    return pt


def update_point(db: Session, *, actor: User, point_id: int, payload) -> TrafficPoint:
    pt = db.get(TrafficPoint, point_id)
    if not pt:
        raise HTTPException(status_code=404, detail="Traffic point not found.")
    if payload.point_name is not None:
        pt.point_name = payload.point_name.strip()
    if payload.address is not None:
        pt.address = payload.address.strip()
    if payload.latitude is not None:
        pt.latitude = payload.latitude
    if payload.longitude is not None:
        pt.longitude = payload.longitude
    if payload.is_active is not None:
        pt.is_active = bool(payload.is_active)
    log_activity(
        db,
        action="point_updated",
        user=actor,
        entity_type="traffic_point",
        entity_id=pt.id,
        details={"point_code": pt.point_code, "is_active": pt.is_active},
    )
    db.commit()
    db.refresh(pt)
    return pt


def _apply_allocation(db: Session, *, actor: User, point: TrafficPoint, zi_id: int, gi_id: int) -> PointAllocation:
    zi = db.get(ZI, zi_id)
    gi = db.get(GI, gi_id)
    if not zi or zi.department_id != point.department_id:
        raise HTTPException(status_code=400, detail="ZI does not belong to this point's department.")
    if not gi or gi.department_id != point.department_id:
        raise HTTPException(status_code=400, detail="GI does not belong to this point's department.")

    now = datetime.now(timezone.utc)
    existing = db.scalars(
        select(PointAllocation).where(
            PointAllocation.point_id == point.id,
            PointAllocation.is_active.is_(True),
        )
    ).all()
    for row in existing:
        row.is_active = False
        row.unassigned_at = now
    db.flush()

    gi.zi_id = zi.id
    alloc = PointAllocation(
        department_id=point.department_id,
        point_id=point.id,
        zi_id=zi.id,
        gi_id=gi.id,
        is_active=True,
        assigned_at=now,
        assigned_by_user_id=actor.id,
    )
    db.add(alloc)
    db.flush()
    return alloc


def reassign_point_allocation(
    db: Session, *, actor: User, point_id: int, zi_id: int, gi_id: int
) -> PointAllocation:
    pt = db.get(TrafficPoint, point_id)
    if not pt:
        raise HTTPException(status_code=404, detail="Traffic point not found.")
    alloc = _apply_allocation(db, actor=actor, point=pt, zi_id=zi_id, gi_id=gi_id)
    log_activity(
        db,
        action="point_allocation_changed",
        user=actor,
        entity_type="point_allocation",
        entity_id=alloc.id,
        details={"point_id": point_id, "zi_id": zi_id, "gi_id": gi_id},
    )
    db.commit()
    db.refresh(alloc)
    return alloc


# ---------------------------------------------------------------------------
# Detail Views: Employees & Attendance (HOD scoped)
# ---------------------------------------------------------------------------

def list_employees_overview(
    db: Session,
    *,
    department_id: int | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[EmployeeSummaryItem]:
    base = (
        select(Employee, Department.name, ZI.full_name, GI.full_name, TrafficPoint.point_code)
        .join(Department, Department.id == Employee.department_id)
        .outerjoin(ZI, ZI.id == Employee.zi_id)
        .outerjoin(GI, GI.id == Employee.gi_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Employee.point_id)
    )
    if department_id is not None:
        base = base.where(Employee.department_id == department_id)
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
        base.order_by(Employee.id.desc()).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()
    items = [
        EmployeeSummaryItem(
            id=e.id,
            employee_id=e.employee_id,
            full_name=e.full_name,
            contact_number=e.contact_number,
            designation=e.designation,
            department_name=d_name,
            zi_name=z_name,
            gi_name=g_name,
            point_code=p_code,
            face_registration_status=e.face_registration_status,
            is_active=e.is_active,
        )
        for e, d_name, z_name, g_name, p_code in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def list_attendance_overview(
    db: Session,
    *,
    target_date: date | None = None,
    status_filter: str | None = None,
    department_id: int | None = None,
    search: str = "",
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[AttendanceSummaryItem]:
    day = target_date or date.today()
    base = (
        select(Attendance, Employee.employee_id, Employee.full_name, Department.name, TrafficPoint.point_code, GI.full_name)
        .join(Employee, Employee.id == Attendance.employee_id)
        .join(Department, Department.id == Attendance.department_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Attendance.point_id)
        .outerjoin(GI, GI.id == Attendance.marked_by_gi_id)
        .where(Attendance.attendance_date == day)
    )
    if status_filter in ("present", "absent", "half_day"):
        base = base.where(Attendance.status == status_filter)
    if department_id is not None:
        base = base.where(Attendance.department_id == department_id)
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(or_(Employee.employee_id.ilike(like), Employee.full_name.ilike(like)))

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(Attendance.marked_at.desc()).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()
    items = [
        AttendanceSummaryItem(
            id=a.id,
            employee_code=emp_code,
            employee_name=emp_name,
            department_name=d_name,
            point_code=p_code,
            gi_name=g_name,
            attendance_date=a.attendance_date,
            status=a.status,  # type: ignore[arg-type]
            face_verified=a.face_verified,
            marked_at=a.marked_at,
        )
        for a, emp_code, emp_name, d_name, p_code, g_name in rows
    ]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)
