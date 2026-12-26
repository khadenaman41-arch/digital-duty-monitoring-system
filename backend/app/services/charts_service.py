"""Real SQL-backed chart aggregations & GI performance metrics (Part 12 — no AI Analytics)."""

from datetime import date, timedelta
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Attendance,
    Department,
    Employee,
    GI,
    PointAllocation,
    Report,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.charts import (
    ChartsDashboardResponse,
    DailyTrendPoint,
    DeptAttendanceBar,
    GiPerformanceRow,
    LabelCountPoint,
    StatusBreakdown,
)
from app.services.employee_service import _resolve_scope


def build_charts_dashboard(db: Session, *, user: User) -> ChartsDashboardResponse:
    role, sc_dept, sc_zi, _ = _resolve_scope(db, user)
    today = date.today()
    start_7d = today - timedelta(days=6)

    # 1. ZI-wise point distribution
    zi_stmt = (
        select(ZI.zi_code, func.count(PointAllocation.id))
        .outerjoin(
            PointAllocation,
            (PointAllocation.zi_id == ZI.id) & (PointAllocation.is_active.is_(True)),
        )
        .where(ZI.is_active.is_(True))
        .group_by(ZI.id, ZI.zi_code)
        .order_by(ZI.id)
    )
    if role == "zi":
        zi_stmt = zi_stmt.where(ZI.id == sc_zi)
    zi_dist = [LabelCountPoint(label=code, count=int(cnt)) for code, cnt in db.execute(zi_stmt).all()]

    # 2. GI-wise point allocation
    gi_pt_stmt = (
        select(GI.gi_code, func.count(PointAllocation.id))
        .outerjoin(
            PointAllocation,
            (PointAllocation.gi_id == GI.id) & (PointAllocation.is_active.is_(True)),
        )
        .where(GI.is_active.is_(True))
        .group_by(GI.id, GI.gi_code)
        .order_by(GI.id)
    )
    if role == "zi":
        gi_pt_stmt = gi_pt_stmt.where(GI.zi_id == sc_zi)
    gi_dist = [LabelCountPoint(label=code, count=int(cnt)) for code, cnt in db.execute(gi_pt_stmt).all()]

    # 3. Present / Absent / Half Day distribution (last 7 days)
    att_scope_stmt = (
        select(Attendance.status, func.count(Attendance.id))
        .join(Employee, Employee.id == Attendance.employee_id)
        .where(Attendance.attendance_date.between(start_7d, today))
        .group_by(Attendance.status)
    )
    if role == "zi":
        att_scope_stmt = att_scope_stmt.where(Employee.zi_id == sc_zi)
    st_map = {s: int(c) for s, c in db.execute(att_scope_stmt).all()}
    status_dist = [
        StatusBreakdown(name="Present", value=st_map.get("present", 0)),
        StatusBreakdown(name="Absent", value=st_map.get("absent", 0)),
        StatusBreakdown(name="Half Day", value=st_map.get("half_day", 0)),
    ]

    # 4. Seven-day attendance trend
    trend_stmt = (
        select(Attendance.attendance_date, Attendance.status, func.count(Attendance.id))
        .join(Employee, Employee.id == Attendance.employee_id)
        .where(Attendance.attendance_date.between(start_7d, today))
        .group_by(Attendance.attendance_date, Attendance.status)
    )
    if role == "zi":
        trend_stmt = trend_stmt.where(Employee.zi_id == sc_zi)
    t_map: dict[tuple[date, str], int] = {(d, s): int(c) for d, s, c in db.execute(trend_stmt).all()}
    seven_day = []
    for offset in range(7):
        day = start_7d + timedelta(days=offset)
        seven_day.append(
            DailyTrendPoint(
                date=day.strftime("%d %b"),
                present=t_map.get((day, "present"), 0),
                absent=t_map.get((day, "absent"), 0),
                half_day=t_map.get((day, "half_day"), 0),
            )
        )

    # 5. Department attendance overview (last 7 days)
    dept_stmt = select(Department).where(Department.status != "archived").order_by(Department.id)
    if role == "zi":
        dept_stmt = dept_stmt.where(Department.id == sc_dept)
    depts = db.scalars(dept_stmt).all()
    d_att_stmt = (
        select(Attendance.department_id, Attendance.status, func.count(Attendance.id))
        .join(Employee, Employee.id == Attendance.employee_id)
        .where(Attendance.attendance_date.between(start_7d, today))
        .group_by(Attendance.department_id, Attendance.status)
    )
    if role == "zi":
        d_att_stmt = d_att_stmt.where(Employee.zi_id == sc_zi)
    da_map: dict[tuple[int, str], int] = {(d_id, s): int(c) for d_id, s, c in db.execute(d_att_stmt).all()}
    dept_overview = [
        DeptAttendanceBar(
            department=d.name,
            present=da_map.get((d.id, "present"), 0),
            absent=da_map.get((d.id, "absent"), 0),
            half_day=da_map.get((d.id, "half_day"), 0),
        )
        for d in depts
    ]

    # 6. GI Performance metrics
    gi_rows_stmt = (
        select(GI, ZI.full_name)
        .outerjoin(ZI, ZI.id == GI.zi_id)
        .where(GI.is_active.is_(True))
        .order_by(GI.id)
    )
    if role == "zi":
        gi_rows_stmt = gi_rows_stmt.where(GI.zi_id == sc_zi)
    gis = db.execute(gi_rows_stmt).all()

    pts_by_gi: dict[int, list[str]] = {}
    for g_id, code in db.execute(
        select(PointAllocation.gi_id, TrafficPoint.point_code)
        .join(TrafficPoint, TrafficPoint.id == PointAllocation.point_id)
        .where(PointAllocation.is_active.is_(True))
        .order_by(TrafficPoint.point_code)
    ).all():
        pts_by_gi.setdefault(g_id, []).append(code)

    emp_by_gi = dict(
        db.execute(
            select(Employee.gi_id, func.count(Employee.id))
            .where(Employee.is_active.is_(True))
            .group_by(Employee.gi_id)
        ).all()
    )
    today_by_gi = dict(
        db.execute(
            select(Attendance.marked_by_gi_id, func.count(Attendance.id))
            .where(Attendance.attendance_date == today)
            .group_by(Attendance.marked_by_gi_id)
        ).all()
    )
    att7_map: dict[tuple[int, str], int] = {
        (g_id, st): int(c)
        for g_id, st, c in db.execute(
            select(Attendance.marked_by_gi_id, Attendance.status, func.count(Attendance.id))
            .where(Attendance.attendance_date.between(start_7d, today))
            .group_by(Attendance.marked_by_gi_id, Attendance.status)
        ).all()
    }
    rep_by_gi = dict(
        db.execute(
            select(Report.gi_id, func.count(Report.id))
            .where(Report.gi_id.is_not(None))
            .group_by(Report.gi_id)
        ).all()
    )

    gi_perf = [
        GiPerformanceRow(
            gi_id=gi.id,
            gi_code=gi.gi_code,
            gi_name=gi.full_name,
            zi_name=zi_name or "Unassigned",
            assigned_points=", ".join(pts_by_gi.get(gi.id, [])) or "—",
            employee_count=int(emp_by_gi.get(gi.id, 0)),
            marked_today=int(today_by_gi.get(gi.id, 0)),
            marked_last_7_days=(
                att7_map.get((gi.id, "present"), 0)
                + att7_map.get((gi.id, "absent"), 0)
                + att7_map.get((gi.id, "half_day"), 0)
            ),
            present_7d=att7_map.get((gi.id, "present"), 0),
            absent_7d=att7_map.get((gi.id, "absent"), 0),
            half_day_7d=att7_map.get((gi.id, "half_day"), 0),
            reports_submitted=int(rep_by_gi.get(gi.id, 0)),
        )
        for gi, zi_name in gis
    ]

    return ChartsDashboardResponse(
        zi_point_distribution=zi_dist,
        gi_point_allocation=gi_dist,
        status_distribution=status_dist,
        seven_day_trend=seven_day,
        department_overview=dept_overview,
        gi_performance=gi_perf,
    )
