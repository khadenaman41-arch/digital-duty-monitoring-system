"""One-click synthetic Indore test dataset seeder for an empty DDMS database.

Strictly refuses to run when any department already exists. Does NOT create
hardcoded login accounts or passwords — HOD creates their own account at /setup
and can assign ZI/GI logins anytime via the ID / Password button.
"""

from datetime import date, datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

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
from app.services.auth_service import log_activity

# Real Indore intersections so Map + Street View work immediately
DEMO_ZONES: tuple[tuple[str, str, str, list[tuple[str, str, str, float, float]]], ...] = (
    (
        "ZI-1",
        "Rajesh Verma",
        "Central Zone",
        [
            ("T1", "Rajwada Square", "Rajwada Main Rd, Indore", 22.7186, 75.8557),
            ("T2", "Palasia Square", "AB Rd, New Palasia, Indore", 22.7244, 75.8839),
        ],
    ),
    (
        "ZI-2",
        "Sunil Sharma",
        "Vijay Nagar Zone",
        [
            ("T3", "Vijay Nagar Square", "AB Rd, Vijay Nagar, Indore", 22.7533, 75.8937),
            ("T4", "LIG Square", "AB Rd, LIG Colony, Indore", 22.7347, 75.8902),
        ],
    ),
    (
        "ZI-3",
        "Manoj Tiwari",
        "South Zone",
        [
            ("T5", "Bhawarkua Square", "AB Rd, Bhawarkua, Indore", 22.6926, 75.8676),
            ("T6", "Tower Square", "Sapna Sangeeta Rd, Indore", 22.7037, 75.8726),
        ],
    ),
    (
        "ZI-4",
        "Deepak Patel",
        "East Zone",
        [
            ("T7", "Geeta Bhawan Square", "AB Rd, Geeta Bhawan, Indore", 22.7165, 75.8831),
            ("T8", "Khajrana Square", "Ring Rd, Khajrana, Indore", 22.7316, 75.9082),
        ],
    ),
    (
        "ZI-5",
        "Amit Joshi",
        "West Zone",
        [
            ("T9", "Airport Road Square", "Aerodrome Rd, Indore", 22.7279, 75.8056),
            ("T10", "Navlakha Square", "AB Rd, Navlakha, Indore", 22.6991, 75.8749),
        ],
    ),
    (
        "ZI-6",
        "Vikram Singh",
        "Bypass Zone",
        [
            ("T11", "MR-10 Junction", "MR-10 Rd, Indore", 22.7652, 75.8819),
        ],
    ),
)

DEMO_STAFF_NAMES = [
    "Rohan Yadav", "Prakash Meena", "Sandeep Chouhan", "Kiran Rathore",
    "Arjun Solanki", "Neha Kulkarni", "Vikas Thakur", "Pooja Jain",
    "Ritesh Dubey", "Ankit Parmar", "Sachin Malviya", "Kavita Mishra",
    "Gaurav Soni", "Harshvardhan Tomar", "Nitin Agrawal", "Ritu Verma",
    "Mayank Shukla", "Devendra Sisodiya", "Pankaj Tiwari", "Shweta Gupta",
    "Ashish Patidar", "Lokesh Sen",
]


def seed_demo_dataset(db: Session, *, actor: User) -> dict[str, int]:
    """Populate a fresh empty database with synthetic Indore demo records."""
    existing_depts = int(db.scalar(select(func.count(Department.id))) or 0)
    if existing_depts > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Test data can only be loaded into an empty database (departments already exist).",
        )

    dept = Department(
        code="TRAFFIC",
        name="Traffic Department",
        description="Urban traffic monitoring, duty points, and field attendance (sample dataset).",
        status="active",
        is_active=True,
    )
    db.add(dept)
    db.flush()

    counts = {
        "departments": 1,
        "zis": 0,
        "gis": 0,
        "points": 0,
        "employees": 0,
        "attendance": 0,
        "alerts": 0,
    }

    gi_idx = 1
    emp_idx = 0
    today = date.today()
    now_utc = datetime.now(timezone.utc)
    created_employees: list[Employee] = []
    first_point: TrafficPoint | None = None
    second_point: TrafficPoint | None = None

    for zi_code, zi_name, zone_name, points in DEMO_ZONES:
        zi = ZI(
            zi_code=zi_code,
            full_name=zi_name,
            department_id=dept.id,
            zone_name=zone_name,
            contact_number=f"98000000{counts['zis'] + 10:02d}",
            is_active=True,
        )
        db.add(zi)
        db.flush()
        counts["zis"] += 1

        for p_code, p_name, p_addr, lat, lng in points:
            pt = TrafficPoint(
                department_id=dept.id,
                point_code=p_code,
                point_name=p_name,
                address=p_addr,
                latitude=lat,
                longitude=lng,
                is_active=True,
            )
            db.add(pt)
            db.flush()
            counts["points"] += 1
            if first_point is None:
                first_point = pt
            elif second_point is None:
                second_point = pt

            gi = GI(
                gi_code=f"GI-{gi_idx}",
                full_name=f"GI {gi_idx} ({p_name.split()[0]})",
                department_id=dept.id,
                zi_id=zi.id,
                contact_number=f"97000000{gi_idx:02d}",
                is_active=True,
            )
            db.add(gi)
            db.flush()
            counts["gis"] += 1

            db.add(
                PointAllocation(
                    department_id=dept.id,
                    point_id=pt.id,
                    zi_id=zi.id,
                    gi_id=gi.id,
                    is_active=True,
                    assigned_by_user_id=actor.id,
                )
            )

            for _ in range(2):
                staff_name = DEMO_STAFF_NAMES[emp_idx % len(DEMO_STAFF_NAMES)]
                emp_idx += 1
                emp = Employee(
                    employee_id=f"EMP-{emp_idx:03d}",
                    full_name=staff_name,
                    contact_number=f"9000000{emp_idx:03d}",
                    designation="Traffic Constable" if emp_idx % 2 else "Duty Officer",
                    joining_date=today - timedelta(days=90 + emp_idx * 5),
                    department_id=dept.id,
                    zi_id=zi.id,
                    gi_id=gi.id,
                    point_id=pt.id,
                    face_registration_status="pending",
                    is_active=True,
                )
                db.add(emp)
                db.flush()
                created_employees.append(emp)
                counts["employees"] += 1

            gi_idx += 1

    # Add 7 days of sample attendance so KPIs, charts, and reports show realistic trends
    for day_offset in range(7):
        att_date = today - timedelta(days=day_offset)
        for i, emp in enumerate(created_employees):
            mod = (i + day_offset) % 10
            if mod < 7:
                st = "present"
                fv = True
            elif mod < 9:
                st = "half_day"
                fv = True
            else:
                st = "absent"
                fv = False
            db.add(
                Attendance(
                    employee_id=emp.id,
                    department_id=dept.id,
                    point_id=emp.point_id,
                    marked_by_gi_id=emp.gi_id,
                    attendance_date=att_date,
                    marked_at=now_utc - timedelta(days=day_offset),
                    status=st,
                    face_verified=fv,
                    liveness_verified=False,
                    is_offline_synced=False,
                )
            )
            counts["attendance"] += 1

    # Sample emergency alerts for testing Alerts workflow
    if first_point:
        db.add(
            EmergencyAlert(
                department_id=dept.id,
                point_id=first_point.id,
                submitted_by_user_id=actor.id,
                title="Heavy Traffic Congestion (Sample)",
                description="High evening peak congestion reported at Rajwada Square.",
                priority="high",
                status="open",
            )
        )
        counts["alerts"] += 1
    if second_point:
        db.add(
            EmergencyAlert(
                department_id=dept.id,
                point_id=second_point.id,
                submitted_by_user_id=actor.id,
                title="Signal Timing Check Required (Sample)",
                description="Routine timer inspection requested at Palasia Square.",
                priority="medium",
                status="acknowledged",
            )
        )
        counts["alerts"] += 1

    log_activity(
        db,
        action="demo_test_data_seeded",
        user=actor,
        entity_type="department",
        entity_id=dept.id,
        details=counts,
    )
    db.commit()
    return counts
