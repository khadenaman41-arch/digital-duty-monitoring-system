"""Interactive map point listing & role-scoped coordinate editing (Part 13).

Visibility:
    - HOD: all active points across non-archived departments
    - ZI:  all active points in their department (own zone points flagged `is_assigned_to_me=True`)
    - GI:  all active points in their department (own assigned point flagged `is_assigned_to_me=True`)

Editing (`PATCH /map/points/{point_id}`) remains strictly restricted:
    - HOD: any point
    - ZI:  only points assigned to their `zi_id`
    - GI:  only the point assigned to their `gi_id`

Never invents coordinates — unconfigured points remain NULL until set by an authorized user.
"""

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models import Department, Employee, GI, PointAllocation, TrafficPoint, User, ZI
from app.schemas.map import MapPointItem
from app.services.auth_service import log_activity
from app.services.employee_service import _resolve_scope


def _employee_counts_by_point(db: Session) -> dict[int, int]:
    rows = db.execute(
        select(Employee.point_id, func.count(Employee.id))
        .where(Employee.is_active.is_(True), Employee.point_id.is_not(None))
        .group_by(Employee.point_id)
    ).all()
    return {int(point_id): int(count) for point_id, count in rows if point_id is not None}


def _is_assigned_to_actor(role: str, alloc_zi_id: int | None, alloc_gi_id: int | None, sc_zi: int | None, sc_gi: int | None) -> bool:
    if role == "hod":
        return True
    if role == "zi":
        return sc_zi is not None and alloc_zi_id == sc_zi
    if role == "gi":
        return sc_gi is not None and alloc_gi_id == sc_gi
    return False


def list_map_points(db: Session, *, user: User, search: str = "") -> list[MapPointItem]:
    role, dept_id, sc_zi, sc_gi = _resolve_scope(db, user)
    zi_user = aliased(User)
    gi_user = aliased(User)
    stmt = (
        select(
            TrafficPoint,
            Department.name,
            ZI.zone_name,
            ZI.zi_code,
            zi_user.login_id,
            ZI.full_name,
            GI.gi_code,
            gi_user.login_id,
            GI.full_name,
            PointAllocation.zi_id,
            PointAllocation.gi_id,
        )
        .join(Department, Department.id == TrafficPoint.department_id)
        .outerjoin(
            PointAllocation,
            (PointAllocation.point_id == TrafficPoint.id) & (PointAllocation.is_active.is_(True)),
        )
        .outerjoin(ZI, ZI.id == PointAllocation.zi_id)
        .outerjoin(zi_user, zi_user.id == ZI.user_id)
        .outerjoin(GI, GI.id == PointAllocation.gi_id)
        .outerjoin(gi_user, gi_user.id == GI.user_id)
        .where(TrafficPoint.is_active.is_(True), Department.status != "archived")
    )
    if role in ("zi", "gi") and dept_id is not None:
        stmt = stmt.where(TrafficPoint.department_id == dept_id)
    if search.strip():
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                TrafficPoint.point_code.ilike(like),
                TrafficPoint.point_name.ilike(like),
                TrafficPoint.address.ilike(like),
                ZI.full_name.ilike(like),
                ZI.zi_code.ilike(like),
                GI.full_name.ilike(like),
                GI.gi_code.ilike(like),
                zi_user.login_id.ilike(like),
                gi_user.login_id.ilike(like),
            )
        )

    emp_counts = _employee_counts_by_point(db)
    rows = db.execute(stmt.order_by(TrafficPoint.id)).all()
    items = [
        MapPointItem(
            id=pt.id,
            point_code=pt.point_code,
            point_name=pt.point_name,
            department_name=d_name,
            zone_name=z_zone or None,
            zi_code=z_code,
            zi_login_id=z_login,
            zi_name=z_name,
            gi_code=g_code,
            gi_login_id=g_login,
            gi_name=g_name,
            address=pt.address,
            latitude=pt.latitude,
            longitude=pt.longitude,
            configured=(pt.latitude is not None and pt.longitude is not None),
            is_assigned_to_me=_is_assigned_to_actor(role, a_zi_id, a_gi_id, sc_zi, sc_gi),
            can_edit=_is_assigned_to_actor(role, a_zi_id, a_gi_id, sc_zi, sc_gi),
            employee_count=emp_counts.get(pt.id, 0),
        )
        for pt, d_name, z_zone, z_code, z_login, z_name, g_code, g_login, g_name, a_zi_id, a_gi_id in rows
    ]
    # Show the current user's allotted points first, keeping stable order by point id.
    items.sort(key=lambda item: (0 if item.is_assigned_to_me else 1, item.id))
    return items


def update_map_point(db: Session, *, user: User, point_id: int, payload) -> MapPointItem:
    role, _, sc_zi, sc_gi = _resolve_scope(db, user)
    pt = db.get(TrafficPoint, point_id)
    if pt is None:
        raise HTTPException(status_code=404, detail="Traffic point not found.")
    alloc = db.scalar(
        select(PointAllocation).where(
            PointAllocation.point_id == point_id,
            PointAllocation.is_active.is_(True),
        )
    )
    if role == "zi" and (alloc is None or alloc.zi_id != sc_zi):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to edit this point.")
    if role == "gi" and (alloc is None or alloc.gi_id != sc_gi):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to edit this point.")

    if payload.latitude is not None or payload.longitude is not None:
        if payload.latitude is None or payload.longitude is None:
            raise HTTPException(status_code=400, detail="Provide both latitude and longitude together.")
        pt.latitude = float(payload.latitude)
        pt.longitude = float(payload.longitude)
    if payload.address is not None:
        pt.address = payload.address.strip()

    log_activity(
        db,
        action="map_point_coordinates_updated",
        user=user,
        entity_type="traffic_point",
        entity_id=pt.id,
        details={"point_code": pt.point_code},
    )
    db.commit()
    db.refresh(pt)
    dept = db.get(Department, pt.department_id)
    zi = db.get(ZI, alloc.zi_id) if alloc else None
    gi = db.get(GI, alloc.gi_id) if alloc else None
    zi_user = db.get(User, zi.user_id) if zi and zi.user_id else None
    gi_user = db.get(User, gi.user_id) if gi and gi.user_id else None
    emp_count = db.scalar(
        select(func.count(Employee.id)).where(Employee.is_active.is_(True), Employee.point_id == pt.id)
    ) or 0
    return MapPointItem(
        id=pt.id,
        point_code=pt.point_code,
        point_name=pt.point_name,
        department_name=dept.name if dept else "",
        zone_name=(zi.zone_name or None) if zi else None,
        zi_code=zi.zi_code if zi else None,
        zi_login_id=zi_user.login_id if zi_user else None,
        zi_name=zi.full_name if zi else None,
        gi_code=gi.gi_code if gi else None,
        gi_login_id=gi_user.login_id if gi_user else None,
        gi_name=gi.full_name if gi else None,
        address=pt.address,
        latitude=pt.latitude,
        longitude=pt.longitude,
        configured=(pt.latitude is not None and pt.longitude is not None),
        is_assigned_to_me=True,
        can_edit=True,
        employee_count=int(emp_count),
    )
