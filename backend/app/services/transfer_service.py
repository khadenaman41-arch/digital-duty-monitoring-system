"""Role-scoped Staff Transfer Management service (Part 14).

Guarantees:
    - HOD: can view all transfers and transfer any active employee to any allocated point.
    - ZI:  can view transfers touching their zone and transfer employees within their own zone only.
    - GI:  read-only access to transfers involving their GI assignment (cannot initiate transfers).
    - Historical attendance records and biometric embeddings are strictly preserved.
    - Every transfer records an immutable StaffTransfer row, ActivityLog entry, and Notifications.
"""

import math
from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models import (
    Department,
    Employee,
    GI,
    Notification,
    PointAllocation,
    StaffTransfer,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.transfers import (
    PaginatedTransfersResponse,
    StaffTransferCreateRequest,
    StaffTransferItem,
    TransferEmployeeOption,
    TransferOptionsResponse,
    TransferPointOption,
)
from app.services.auth_service import log_activity
from app.services.employee_service import _resolve_scope


def _paginate_meta(total: int, page: int, page_size: int) -> tuple[int, int, int]:
    safe_size = max(1, min(int(page_size), 100))
    total_pages = max(1, math.ceil(total / safe_size)) if total else 1
    safe_page = max(1, min(int(page), total_pages))
    return safe_page, safe_size, total_pages


def _build_transfer_item(db: Session, row: StaffTransfer) -> StaffTransferItem:
    emp = db.get(Employee, row.employee_id)
    from_dept = db.get(Department, row.from_department_id) if row.from_department_id else None
    to_dept = db.get(Department, row.to_department_id)
    from_zi = db.get(ZI, row.from_zi_id) if row.from_zi_id else None
    to_zi = db.get(ZI, row.to_zi_id) if row.to_zi_id else None
    from_gi = db.get(GI, row.from_gi_id) if row.from_gi_id else None
    to_gi = db.get(GI, row.to_gi_id) if row.to_gi_id else None
    from_pt = db.get(TrafficPoint, row.from_point_id) if row.from_point_id else None
    to_pt = db.get(TrafficPoint, row.to_point_id) if row.to_point_id else None
    actor = db.get(User, row.transferred_by_user_id) if row.transferred_by_user_id else None
    return StaffTransferItem(
        id=row.id,
        employee_pk=row.employee_id,
        employee_code=emp.employee_id if emp else f"EMP-{row.employee_id}",
        employee_name=emp.full_name if emp else "Unknown Employee",
        from_department_name=from_dept.name if from_dept else None,
        to_department_name=to_dept.name if to_dept else "",
        from_zi_name=from_zi.full_name if from_zi else None,
        to_zi_name=to_zi.full_name if to_zi else None,
        from_gi_name=from_gi.full_name if from_gi else None,
        to_gi_name=to_gi.full_name if to_gi else None,
        from_point_code=from_pt.point_code if from_pt else None,
        from_point_name=from_pt.point_name if from_pt else None,
        to_point_code=to_pt.point_code if to_pt else None,
        to_point_name=to_pt.point_name if to_pt else None,
        transfer_date=row.transfer_date,
        reason=row.reason,
        transferred_by_name=actor.full_name if actor else None,
        created_at=row.created_at,
    )


def get_transfer_options(db: Session, *, user: User) -> TransferOptionsResponse:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    if role == "gi":
        return TransferOptionsResponse(can_transfer=False, role=role, employees=[], destination_points=[])

    emp_stmt = (
        select(Employee, Department.name, ZI.full_name, GI.full_name, TrafficPoint.point_code, TrafficPoint.point_name)
        .join(Department, Department.id == Employee.department_id)
        .outerjoin(ZI, ZI.id == Employee.zi_id)
        .outerjoin(GI, GI.id == Employee.gi_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Employee.point_id)
        .where(Employee.is_active.is_(True), Department.status != "archived")
    )
    if role == "zi":
        emp_stmt = emp_stmt.where(Employee.zi_id == sc_zi)

    employees = [
        TransferEmployeeOption(
            id=emp.id,
            employee_id=emp.employee_id,
            full_name=emp.full_name,
            designation=emp.designation,
            department_id=emp.department_id,
            department_name=d_name,
            zi_id=emp.zi_id,
            zi_name=z_name,
            gi_id=emp.gi_id,
            gi_name=g_name,
            point_id=emp.point_id,
            point_code=p_code,
            point_name=p_name,
        )
        for emp, d_name, z_name, g_name, p_code, p_name in db.execute(
            emp_stmt.order_by(Employee.full_name.asc(), Employee.id.asc())
        ).all()
    ]

    pt_stmt = (
        select(TrafficPoint, Department, ZI, GI)
        .join(Department, Department.id == TrafficPoint.department_id)
        .join(
            PointAllocation,
            (PointAllocation.point_id == TrafficPoint.id) & (PointAllocation.is_active.is_(True)),
        )
        .join(ZI, ZI.id == PointAllocation.zi_id)
        .join(GI, GI.id == PointAllocation.gi_id)
        .where(
            TrafficPoint.is_active.is_(True),
            Department.status != "archived",
            ZI.is_active.is_(True),
            GI.is_active.is_(True),
        )
    )
    if role == "zi":
        pt_stmt = pt_stmt.where(PointAllocation.zi_id == sc_zi)

    destination_points = [
        TransferPointOption(
            point_id=pt.id,
            point_code=pt.point_code,
            point_name=pt.point_name,
            department_id=dept.id,
            department_name=dept.name,
            zi_id=zi.id,
            zi_name=zi.full_name,
            gi_id=gi.id,
            gi_name=gi.full_name,
        )
        for pt, dept, zi, gi in db.execute(pt_stmt.order_by(TrafficPoint.id.asc())).all()
    ]

    return TransferOptionsResponse(
        can_transfer=True,
        role=role,
        employees=employees,
        destination_points=destination_points,
    )


def list_transfers(
    db: Session,
    *,
    user: User,
    search: str = "",
    page: int = 1,
    page_size: int = 20,
) -> PaginatedTransfersResponse:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)

    from_pt = aliased(TrafficPoint)
    to_pt = aliased(TrafficPoint)

    base = (
        select(StaffTransfer)
        .join(Employee, Employee.id == StaffTransfer.employee_id)
        .outerjoin(from_pt, from_pt.id == StaffTransfer.from_point_id)
        .outerjoin(to_pt, to_pt.id == StaffTransfer.to_point_id)
    )
    if role == "zi":
        base = base.where(
            or_(StaffTransfer.from_zi_id == sc_zi, StaffTransfer.to_zi_id == sc_zi)
        )
    elif role == "gi":
        base = base.where(
            or_(StaffTransfer.from_gi_id == sc_gi, StaffTransfer.to_gi_id == sc_gi)
        )

    if search.strip():
        like = f"%{search.strip()}%"
        base = base.where(
            or_(
                Employee.employee_id.ilike(like),
                Employee.full_name.ilike(like),
                StaffTransfer.reason.ilike(like),
                from_pt.point_code.ilike(like),
                to_pt.point_code.ilike(like),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(base.subquery())) or 0)
    safe_page, safe_size, total_pages = _paginate_meta(total, page, page_size)
    rows = db.scalars(
        base.order_by(StaffTransfer.transfer_date.desc(), StaffTransfer.id.desc())
        .offset((safe_page - 1) * safe_size)
        .limit(safe_size)
    ).all()

    return PaginatedTransfersResponse(
        items=[_build_transfer_item(db, r) for r in rows],
        total=total,
        page=safe_page,
        page_size=safe_size,
        total_pages=total_pages,
    )


def create_transfer(
    db: Session,
    *,
    user: User,
    payload: StaffTransferCreateRequest,
) -> StaffTransferItem:
    role, _, sc_zi, _ = _resolve_scope(db, user)
    if role not in ("hod", "zi"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only HOD or ZI can execute staff transfers.",
        )

    emp = db.get(Employee, payload.employee_pk)
    if emp is None or not emp.is_active:
        raise HTTPException(status_code=404, detail="Active employee not found.")

    if role == "zi" and emp.zi_id != sc_zi:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only transfer employees currently assigned to your zone.",
        )

    to_pt = db.get(TrafficPoint, payload.to_point_id)
    if to_pt is None or not to_pt.is_active:
        raise HTTPException(status_code=404, detail="Active destination point not found.")

    to_dept = db.get(Department, to_pt.department_id)
    if to_dept is None or to_dept.status == "archived":
        raise HTTPException(status_code=400, detail="Destination department is archived.")

    alloc = db.scalar(
        select(PointAllocation).where(
            PointAllocation.point_id == to_pt.id,
            PointAllocation.is_active.is_(True),
        )
    )
    if alloc is None:
        raise HTTPException(
            status_code=400,
            detail="Destination point has no active ZI/GI allocation. Assign it before transferring staff.",
        )

    if role == "zi" and alloc.zi_id != sc_zi:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ZI can only transfer employees to points within their own assigned zone.",
        )

    if (
        emp.department_id == to_pt.department_id
        and emp.zi_id == alloc.zi_id
        and emp.gi_id == alloc.gi_id
        and emp.point_id == to_pt.id
    ):
        raise HTTPException(
            status_code=400,
            detail="Employee is already assigned to this point, GI, and ZI.",
        )

    cleaned_reason = payload.reason.strip()
    if len(cleaned_reason) < 5:
        raise HTTPException(status_code=400, detail="Transfer reason must be at least 5 characters.")

    from_dept_id = emp.department_id
    from_zi_id = emp.zi_id
    from_gi_id = emp.gi_id
    from_pt_id = emp.point_id

    from_pt = db.get(TrafficPoint, from_pt_id) if from_pt_id else None

    transfer = StaffTransfer(
        employee_id=emp.id,
        from_department_id=from_dept_id,
        to_department_id=to_pt.department_id,
        from_zi_id=from_zi_id,
        to_zi_id=alloc.zi_id,
        from_gi_id=from_gi_id,
        to_gi_id=alloc.gi_id,
        from_point_id=from_pt_id,
        to_point_id=to_pt.id,
        transfer_date=payload.transfer_date,
        reason=cleaned_reason,
        transferred_by_user_id=user.id,
    )
    db.add(transfer)

    # Update active assignment on Employee while strictly preserving past attendance & biometrics.
    emp.department_id = to_pt.department_id
    emp.zi_id = alloc.zi_id
    emp.gi_id = alloc.gi_id
    emp.point_id = to_pt.id
    db.flush()

    log_activity(
        db,
        action="staff_transferred",
        user=user,
        entity_type="employee",
        entity_id=str(emp.id),
        details={
            "transfer_id": transfer.id,
            "employee_code": emp.employee_id,
            "from_point_code": from_pt.point_code if from_pt else None,
            "to_point_code": to_pt.point_code,
            "transfer_date": str(payload.transfer_date),
            "reason": cleaned_reason,
        },
    )

    # Notify affected ZI/GI account owners (deduplicated, skip acting user).
    recipient_ids: set[int] = set()
    for zi_id in (from_zi_id, alloc.zi_id):
        if zi_id:
            z_obj = db.get(ZI, zi_id)
            if z_obj and z_obj.user_id and z_obj.user_id != user.id:
                recipient_ids.add(z_obj.user_id)
    for gi_id in (from_gi_id, alloc.gi_id):
        if gi_id:
            g_obj = db.get(GI, gi_id)
            if g_obj and g_obj.user_id and g_obj.user_id != user.id:
                recipient_ids.add(g_obj.user_id)

    from_label = from_pt.point_code if from_pt else "Unassigned"
    msg = (
        f"{emp.full_name} ({emp.employee_id}) transferred from {from_label} to "
        f"{to_pt.point_code} effective {payload.transfer_date}. Reason: {cleaned_reason}"
    )
    for uid in recipient_ids:
        db.add(
            Notification(
                recipient_user_id=uid,
                title=f"Staff Transfer: {emp.employee_id}",
                message=msg,
                category="transfer",
                related_entity_type="staff_transfer",
                related_entity_id=str(transfer.id),
            )
        )

    db.commit()
    db.refresh(transfer)
    return _build_transfer_item(db, transfer)
