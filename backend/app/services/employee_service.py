"""Role-scoped Employee Management & Contact Directory service (Part 8).

Strictly enforces data scoping:
    - HOD: organization-wide
    - ZI:  only employees assigned to their `zi_id`
    - GI:  only employees assigned to their `gi_id`
"""

from datetime import datetime, timezone
import math
import re
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    ActivityLog,
    Attendance,
    Department,
    Employee,
    EmployeeFaceEmbedding,
    GI,
    PointAllocation,
    StaffTransfer,
    TrafficPoint,
    User,
    ZI,
)
from app.services import face_engine
from app.schemas.employees import (
    ContactChangeEntry,
    DirectoryFilterOptions,
    EmployeeDirectoryItem,
    EmployeeHistoryResponse,
    FilterOption,
)
from app.schemas.hod import PaginatedResponse
from app.services.auth_service import log_activity

INDIAN_MOBILE_RE = re.compile(r"^(?:\+91)?([6-9]\d{9})$")
EMP_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")


def normalize_indian_mobile(value: str, label: str = "Mobile number") -> str:
    compact = (value or "").strip().replace(" ", "").replace("-", "")
    match = INDIAN_MOBILE_RE.fullmatch(compact)
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{label} must be a valid 10-digit Indian mobile number (optionally prefixed with +91).",
        )
    return match.group(1)


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def _resolve_scope(db: Session, user: User) -> tuple[str, int | None, int | None, int | None]:
    """Return (role, dept_id, zi_id, gi_id) strictly derived from DB."""
    if user.role == "hod":
        return "hod", None, None, None
    if user.role == "zi":
        zi = db.scalar(select(ZI).where(ZI.user_id == user.id, ZI.is_active.is_(True)))
        if zi is None:
            raise HTTPException(status_code=403, detail="No active ZI profile linked to this account.")
        return "zi", zi.department_id, zi.id, None
    if user.role == "gi":
        gi = db.scalar(select(GI).where(GI.user_id == user.id, GI.is_active.is_(True)))
        if gi is None:
            raise HTTPException(status_code=403, detail="No active GI profile linked to this account.")
        return "gi", gi.department_id, gi.zi_id, gi.id
    raise HTTPException(status_code=403, detail="Unauthorized role.")


def _to_item(emp: Employee, d_name: str, z_name: str | None, g_name: str | None, p_code: str | None) -> EmployeeDirectoryItem:
    history = [
        ContactChangeEntry(**entry) if isinstance(entry, dict) else ContactChangeEntry(changed_by="system", changed_at="")
        for entry in (emp.contact_number_history or [])
    ]
    return EmployeeDirectoryItem(
        id=emp.id,
        employee_id=emp.employee_id,
        full_name=emp.full_name,
        contact_number=emp.contact_number,
        alternate_contact_number=emp.alternate_contact_number,
        designation=emp.designation,
        joining_date=emp.joining_date,
        department_id=emp.department_id,
        department_name=d_name,
        zi_id=emp.zi_id,
        zi_name=z_name,
        gi_id=emp.gi_id,
        gi_name=g_name,
        point_id=emp.point_id,
        point_code=p_code,
        face_registration_status=emp.face_registration_status,
        is_active=emp.is_active,
        contact_number_history=history,
    )


def _assert_employee_in_scope(db: Session, user: User, employee_pk: int) -> Employee:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    emp = db.get(Employee, employee_pk)
    if emp is None:
        raise HTTPException(status_code=404, detail="Employee not found.")
    if role == "zi" and emp.zi_id != sc_zi:
        raise HTTPException(status_code=403, detail="Not authorized to access this employee.")
    if role == "gi" and emp.gi_id != sc_gi:
        raise HTTPException(status_code=403, detail="Not authorized to access this employee.")
    return emp


def get_filter_options(db: Session, *, user: User) -> DirectoryFilterOptions:
    role, sc_dept, sc_zi, sc_gi = _resolve_scope(db, user)

    d_stmt = select(Department).where(Department.status != "archived").order_by(Department.name)
    z_stmt = select(ZI).where(ZI.is_active.is_(True)).order_by(ZI.zi_code)
    g_stmt = select(GI).where(GI.is_active.is_(True)).order_by(GI.gi_code)
    p_stmt = select(TrafficPoint).where(TrafficPoint.is_active.is_(True)).order_by(TrafficPoint.point_code)
    desig_stmt = select(Employee.designation).distinct().order_by(Employee.designation)

    if role == "zi":
        d_stmt = d_stmt.where(Department.id == sc_dept)
        z_stmt = z_stmt.where(ZI.id == sc_zi)
        g_stmt = g_stmt.where(GI.zi_id == sc_zi)
        pt_ids = select(PointAllocation.point_id).where(PointAllocation.zi_id == sc_zi, PointAllocation.is_active.is_(True))
        p_stmt = p_stmt.where(TrafficPoint.id.in_(pt_ids))
        desig_stmt = desig_stmt.where(Employee.zi_id == sc_zi)
    elif role == "gi":
        d_stmt = d_stmt.where(Department.id == sc_dept)
        z_stmt = z_stmt.where(ZI.id == sc_zi) if sc_zi else z_stmt.where(False)
        g_stmt = g_stmt.where(GI.id == sc_gi)
        pt_ids = select(PointAllocation.point_id).where(PointAllocation.gi_id == sc_gi, PointAllocation.is_active.is_(True))
        p_stmt = p_stmt.where(TrafficPoint.id.in_(pt_ids))
        desig_stmt = desig_stmt.where(Employee.gi_id == sc_gi)

    return DirectoryFilterOptions(
        departments=[FilterOption(id=d.id, label=d.name) for d in db.scalars(d_stmt).all()],
        zis=[FilterOption(id=z.id, label=f"{z.zi_code} · {z.full_name}") for z in db.scalars(z_stmt).all()],
        gis=[FilterOption(id=g.id, label=f"{g.gi_code} · {g.full_name}") for g in db.scalars(g_stmt).all()],
        points=[FilterOption(id=p.id, label=f"{p.point_code} · {p.point_name}") for p in db.scalars(p_stmt).all()],
        designations=[d for d in db.scalars(desig_stmt).all() if d],
    )


def list_directory(
    db: Session,
    *,
    user: User,
    search: str = "",
    designation: str = "",
    department_id: int | None = None,
    zi_id: int | None = None,
    gi_id: int | None = None,
    point_id: int | None = None,
    active_only: bool | None = None,
    page: int = 1,
    page_size: int = 15,
) -> PaginatedResponse[EmployeeDirectoryItem]:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    base = (
        select(Employee, Department.name, ZI.full_name, GI.full_name, TrafficPoint.point_code)
        .join(Department, Department.id == Employee.department_id)
        .outerjoin(ZI, ZI.id == Employee.zi_id)
        .outerjoin(GI, GI.id == Employee.gi_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Employee.point_id)
    )
    if role == "zi":
        base = base.where(Employee.zi_id == sc_zi)
    elif role == "gi":
        base = base.where(Employee.gi_id == sc_gi)

    if department_id is not None and role == "hod":
        base = base.where(Employee.department_id == department_id)
    if zi_id is not None and role == "hod":
        base = base.where(Employee.zi_id == zi_id)
    if gi_id is not None and role in ("hod", "zi"):
        base = base.where(Employee.gi_id == gi_id)
    if point_id is not None:
        base = base.where(Employee.point_id == point_id)
    if designation.strip():
        base = base.where(Employee.designation.ilike(f"%{designation.strip()}%"))
    if active_only is True:
        base = base.where(Employee.is_active.is_(True))
    elif active_only is False:
        base = base.where(Employee.is_active.is_(False))
    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(
            or_(
                Employee.employee_id.ilike(like),
                Employee.full_name.ilike(like),
                Employee.contact_number.ilike(like),
                Employee.designation.ilike(like),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.execute(
        base.order_by(Employee.full_name).offset((safe_page - 1) * safe_size).limit(safe_size)
    ).all()
    items = [_to_item(e, dn, zn, gn, pc) for e, dn, zn, gn, pc in rows]
    return PaginatedResponse(items=items, total=total, page=safe_page, page_size=safe_size, total_pages=total_pages)


def create_employee(db: Session, *, user: User, payload) -> EmployeeDirectoryItem:
    role, sc_dept, sc_zi, sc_gi = _resolve_scope(db, user)
    if role not in ("zi", "gi"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only ZI or GI accounts can register new employees.",
        )

    code = payload.employee_id.strip()
    if not EMP_CODE_RE.fullmatch(code):
        raise HTTPException(status_code=400, detail="Employee ID must be 2-64 letters, numbers, '-' or '_'.")
    mobile = normalize_indian_mobile(payload.contact_number, "Contact number")
    alt_mobile = (
        normalize_indian_mobile(payload.alternate_contact_number, "Alternate contact number")
        if payload.alternate_contact_number and payload.alternate_contact_number.strip()
        else None
    )

    # Mandatory face scan & consent during new employee registration
    if not getattr(payload, "consent_confirmed", False):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit employee biometric consent is required during registration.",
        )
    face_images = getattr(payload, "face_images_base64", None) or []
    if len(face_images) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least 3 live face scan samples are required when adding a new employee.",
        )

    # Prevent duplicate Employee ID before running expensive CV detection
    existing_code = db.scalar(select(Employee.id).where(Employee.employee_id == code))
    if existing_code is not None:
        raise HTTPException(status_code=409, detail="That Employee ID already exists.")

    dept_id = sc_dept
    zi_id = sc_zi
    gi_id = payload.gi_id
    point_id = payload.point_id

    if role == "gi":
        dept_id, zi_id, gi_id = sc_dept, sc_zi, sc_gi
        alloc = db.scalar(
            select(PointAllocation).where(PointAllocation.gi_id == sc_gi, PointAllocation.is_active.is_(True))
        )
        point_id = alloc.point_id if alloc else None
    else:
        dept_id, zi_id = sc_dept, sc_zi
        if gi_id is not None:
            gi = db.get(GI, gi_id)
            if not gi or gi.zi_id != sc_zi:
                raise HTTPException(status_code=403, detail="Selected GI does not belong to your zone.")
        if point_id is not None:
            alloc = db.scalar(
                select(PointAllocation).where(
                    PointAllocation.point_id == point_id,
                    PointAllocation.zi_id == sc_zi,
                    PointAllocation.is_active.is_(True),
                )
            )
            if not alloc:
                raise HTTPException(status_code=403, detail="Selected point does not belong to your zone.")
            gi_id = gi_id or alloc.gi_id

    # Extract & verify face samples BEFORE creating employee record (atomic)
    threshold = get_settings().face_match_threshold
    extracted = []
    quality_scores: list[float] = []
    for idx, img_b64 in enumerate(face_images, start=1):
        try:
            frame = face_engine.decode_base64_image(img_b64)
            _, embedding, q_score = face_engine.detect_and_extract_single_face(frame)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Face sample {idx}: {exc}",
            ) from exc
        except RuntimeError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        if extracted:
            same_score = face_engine.cosine_similarity(extracted[0], embedding)
            if same_score < threshold:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Face sample {idx} does not match Sample 1. Keep the same employee centered.",
                )
        extracted.append(embedding)
        quality_scores.append(q_score)

    # Check for duplicate face already registered to another employee
    other_rows = db.execute(
        select(Employee.employee_id, EmployeeFaceEmbedding.embedding_ciphertext)
        .join(Employee, Employee.id == EmployeeFaceEmbedding.employee_id)
        .where(EmployeeFaceEmbedding.is_active.is_(True), Employee.is_active.is_(True))
    ).all()
    for other_code, other_cipher in other_rows:
        try:
            other_emb = face_engine.decrypt_embedding(other_cipher)
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        for sample_emb in extracted:
            if face_engine.cosine_similarity(sample_emb, other_emb) >= threshold:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"This face appears to already be registered under Employee ID '{other_code}'.",
                )

    now = datetime.now(timezone.utc)
    emp = Employee(
        employee_id=code,
        full_name=payload.full_name.strip(),
        contact_number=mobile,
        alternate_contact_number=alt_mobile,
        contact_number_history=[],
        designation=payload.designation.strip(),
        joining_date=payload.joining_date,
        department_id=int(dept_id),
        zi_id=zi_id,
        gi_id=gi_id,
        point_id=point_id,
        face_registration_status="registered",
        face_consent_at=now,
        is_active=True,
    )
    db.add(emp)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="That Employee ID already exists.") from exc

    for idx, (emb_vec, q_score) in enumerate(zip(extracted, quality_scores), start=1):
        try:
            cipher = face_engine.encrypt_embedding(emb_vec)
        except RuntimeError as exc:
            db.rollback()
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        db.add(
            EmployeeFaceEmbedding(
                employee_id=emp.id,
                sample_index=idx,
                embedding_ciphertext=cipher,
                encryption_version="fernet-v1",
                model_name="sface_2021dec",
                quality_score=round(float(q_score), 4),
                consent_recorded_at=now,
                captured_by_user_id=user.id,
                is_active=True,
            )
        )

    log_activity(
        db,
        action="employee_created_with_face",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": code, "face_samples": len(extracted)},
    )
    db.commit()
    return get_employee_detail(db, user=user, employee_pk=emp.id).employee


def update_employee(db: Session, *, user: User, employee_pk: int, payload) -> EmployeeDirectoryItem:
    emp = _assert_employee_in_scope(db, user, employee_pk)
    history = list(emp.contact_number_history or [])
    now_iso = datetime.now(timezone.utc).isoformat()

    if payload.full_name is not None:
        emp.full_name = payload.full_name.strip()
    if payload.contact_number is not None:
        cleaned = normalize_indian_mobile(payload.contact_number, "Contact number")
        if cleaned != emp.contact_number:
            history.append(
                {
                    "field": "contact_number",
                    "old": emp.contact_number,
                    "new": cleaned,
                    "changed_by": user.login_id,
                    "changed_at": now_iso,
                }
            )
            emp.contact_number = cleaned
    if payload.alternate_contact_number is not None:
        raw_alt = payload.alternate_contact_number.strip()
        cleaned_alt = normalize_indian_mobile(raw_alt, "Alternate contact number") if raw_alt else None
        if cleaned_alt != emp.alternate_contact_number:
            history.append(
                {
                    "field": "alternate_contact_number",
                    "old": emp.alternate_contact_number,
                    "new": cleaned_alt,
                    "changed_by": user.login_id,
                    "changed_at": now_iso,
                }
            )
            emp.alternate_contact_number = cleaned_alt
    if payload.designation is not None:
        emp.designation = payload.designation.strip()
    if payload.joining_date is not None:
        emp.joining_date = payload.joining_date
    if payload.is_active is not None:
        emp.is_active = bool(payload.is_active)

    emp.contact_number_history = history
    log_activity(
        db,
        action="employee_updated",
        user=user,
        entity_type="employee",
        entity_id=emp.id,
        details={"employee_id": emp.employee_id, "is_active": emp.is_active},
    )
    db.commit()
    return get_employee_detail(db, user=user, employee_pk=emp.id).employee


def get_employee_detail(db: Session, *, user: User, employee_pk: int) -> EmployeeHistoryResponse:
    emp = _assert_employee_in_scope(db, user, employee_pk)
    dept = db.get(Department, emp.department_id)
    zi = db.get(ZI, emp.zi_id) if emp.zi_id else None
    gi = db.get(GI, emp.gi_id) if emp.gi_id else None
    pt = db.get(TrafficPoint, emp.point_id) if emp.point_id else None

    recent_att = [
        {
            "date": str(a.attendance_date),
            "status": a.status,
            "face_verified": a.face_verified,
            "marked_at": a.marked_at.isoformat(),
        }
        for a in db.scalars(
            select(Attendance)
            .where(Attendance.employee_id == emp.id)
            .order_by(Attendance.attendance_date.desc())
            .limit(20)
        ).all()
    ]
    transfers = [
        {
            "transfer_date": str(t.transfer_date),
            "reason": t.reason,
            "from_point_id": t.from_point_id,
            "to_point_id": t.to_point_id,
        }
        for t in db.scalars(
            select(StaffTransfer)
            .where(StaffTransfer.employee_id == emp.id)
            .order_by(StaffTransfer.transfer_date.desc())
            .limit(20)
        ).all()
    ]
    events = [
        {
            "action": ev.action,
            "user_role": ev.user_role,
            "created_at": ev.created_at.isoformat(),
        }
        for ev in db.scalars(
            select(ActivityLog)
            .where(ActivityLog.entity_type == "employee", ActivityLog.entity_id == str(emp.id))
            .order_by(ActivityLog.created_at.desc())
            .limit(20)
        ).all()
    ]

    return EmployeeHistoryResponse(
        employee=_to_item(
            emp,
            dept.name if dept else "",
            zi.full_name if zi else None,
            gi.full_name if gi else None,
            pt.point_code if pt else None,
        ),
        recent_attendance=recent_att,
        transfers=transfers,
        activity_events=events,
    )
