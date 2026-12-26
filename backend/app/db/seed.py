"""Idempotent initial seed script for the Traffic Department organizational structure.

Creates:
    - 1 Traffic Department
    - 6 ZIs (ZI 1 .. ZI 6)
    - 11 Traffic Points (T1 .. T11) with NULL coordinates (no invented coordinates)
    - 11 GIs (GI 1 .. GI 11), one assigned per point initially
    - Initial point allocations:
        ZI 1 -> T1, T2
        ZI 2 -> T3, T4
        ZI 3 -> T5, T6
        ZI 4 -> T7, T8
        ZI 5 -> T9, T10
        ZI 6 -> T11

SECURITY: No user login accounts, passwords, or demo credentials are inserted.
Run from NEXORA/backend:
    .\\.venv\\Scripts\\python.exe -m app.db.seed
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import Department, GI, PointAllocation, TrafficPoint, ZI


INITIAL_TRAFFIC_ALLOCATIONS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("ZI-1", "ZI 1", ("T1", "T2")),
    ("ZI-2", "ZI 2", ("T3", "T4")),
    ("ZI-3", "ZI 3", ("T5", "T6")),
    ("ZI-4", "ZI 4", ("T7", "T8")),
    ("ZI-5", "ZI 5", ("T9", "T10")),
    ("ZI-6", "ZI 6", ("T11",)),
)


def seed_initial_traffic_department(db: Session) -> dict[str, int]:
    """Insert initial Traffic Department hierarchy idempotently (safe to re-run)."""
    counts = {"departments": 0, "zis": 0, "gis": 0, "points": 0, "allocations": 0}

    dept = db.scalar(select(Department).where(Department.code == "TRAFFIC"))
    if dept is None:
        dept = Department(
            code="TRAFFIC",
            name="Traffic Department",
            description="Initial Traffic Department managing urban traffic points and field staff.",
            status="active",
            is_active=True,
        )
        db.add(dept)
        db.flush()
        counts["departments"] += 1

    gi_counter = 1
    for zi_code, zi_name, point_codes in INITIAL_TRAFFIC_ALLOCATIONS:
        zi = db.scalar(select(ZI).where(ZI.zi_code == zi_code))
        if zi is None:
            zi = ZI(
                zi_code=zi_code,
                full_name=zi_name,
                department_id=dept.id,
                zone_name=f"Zone {zi_code.split('-')[1]}",
                is_active=True,
            )
            db.add(zi)
            db.flush()
            counts["zis"] += 1

        for point_code in point_codes:
            point = db.scalar(
                select(TrafficPoint).where(
                    TrafficPoint.department_id == dept.id,
                    TrafficPoint.point_code == point_code,
                )
            )
            if point is None:
                point = TrafficPoint(
                    department_id=dept.id,
                    point_code=point_code,
                    point_name=f"Traffic Point {point_code}",
                    address="",
                    latitude=None,
                    longitude=None,
                    is_active=True,
                )
                db.add(point)
                db.flush()
                counts["points"] += 1

            gi_code = f"GI-{gi_counter}"
            gi = db.scalar(select(GI).where(GI.gi_code == gi_code))
            if gi is None:
                gi = GI(
                    gi_code=gi_code,
                    full_name=f"GI {gi_counter}",
                    department_id=dept.id,
                    zi_id=zi.id,
                    is_active=True,
                )
                db.add(gi)
                db.flush()
                counts["gis"] += 1

            active_alloc = db.scalar(
                select(PointAllocation).where(
                    PointAllocation.point_id == point.id,
                    PointAllocation.is_active.is_(True),
                )
            )
            if active_alloc is None:
                alloc = PointAllocation(
                    department_id=dept.id,
                    point_id=point.id,
                    zi_id=zi.id,
                    gi_id=gi.id,
                    is_active=True,
                )
                db.add(alloc)
                counts["allocations"] += 1

            gi_counter += 1

    db.commit()
    return counts


def main() -> None:
    with SessionLocal() as db:
        result = seed_initial_traffic_department(db)
    print("Initial Traffic Department seed complete:", result)


if __name__ == "__main__":
    main()
