"""HOD-only REST API routes (Department Overview, CRUD, Allocations, Archiving)."""

from datetime import date
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.seed_demo import seed_demo_dataset
from app.db.session import get_db
from app.models import User
from app.schemas.auth import MessageResponse
from app.schemas.hod import (
    AllocationUpdateRequest,
    AttendanceSummaryItem,
    DepartmentCreateRequest,
    DepartmentImpactResponse,
    DepartmentUpdateRequest,
    EmployeeSummaryItem,
    GiCreateRequest,
    GiItem,
    GiUpdateRequest,
    HodOverviewResponse,
    PaginatedResponse,
    PointCreateRequest,
    PointItem,
    PointUpdateRequest,
    ZiCreateRequest,
    ZiItem,
    ZiUpdateRequest,
)
from app.services import hod_service

router = APIRouter(prefix="/hod", tags=["HOD Authority"])
hod_only = require_roles("hod")


@router.get("/overview", response_model=HodOverviewResponse)
def overview(
    target_date: date | None = Query(default=None),
    include_archived: bool = Query(default=False),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> HodOverviewResponse:
    return hod_service.get_hod_overview(db, target_date=target_date, include_archived=include_archived)


@router.post("/departments", status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    dept = hod_service.create_department(
        db, actor=user, code=payload.code, name=payload.name, description=payload.description
    )
    return {"id": dept.id, "code": dept.code, "name": dept.name, "status": dept.status}


@router.patch("/departments/{department_id}")
def update_department(
    department_id: int,
    payload: DepartmentUpdateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    dept = hod_service.update_department(
        db,
        actor=user,
        department_id=department_id,
        name=payload.name,
        description=payload.description,
        is_active=payload.is_active,
    )
    return {"id": dept.id, "name": dept.name, "status": dept.status, "is_active": dept.is_active}


@router.get("/departments/{department_id}/impact", response_model=DepartmentImpactResponse)
def department_impact(
    department_id: int,
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> DepartmentImpactResponse:
    return hod_service.get_department_delete_impact(db, department_id)


@router.delete("/departments/{department_id}", response_model=MessageResponse)
def archive_department(
    department_id: int,
    confirm_twice: bool = Query(default=False),
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> MessageResponse:
    dept = hod_service.archive_department(
        db, actor=user, department_id=department_id, confirmed_twice=confirm_twice
    )
    return MessageResponse(message=f"Department '{dept.name}' archived with all historical records preserved.")


@router.get("/zis", response_model=PaginatedResponse[ZiItem])
def list_zis(
    department_id: int | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ZiItem]:
    return hod_service.list_zis(db, department_id=department_id, search=search, page=page, page_size=page_size)


@router.post("/zis", status_code=status.HTTP_201_CREATED)
def create_zi(
    payload: ZiCreateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    zi = hod_service.create_zi(db, actor=user, payload=payload)
    return {"id": zi.id, "zi_code": zi.zi_code, "full_name": zi.full_name}


@router.patch("/zis/{zi_id}")
def update_zi(
    zi_id: int,
    payload: ZiUpdateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    zi = hod_service.update_zi(db, actor=user, zi_id=zi_id, payload=payload)
    return {"id": zi.id, "full_name": zi.full_name, "is_active": zi.is_active}


@router.get("/gis", response_model=PaginatedResponse[GiItem])
def list_gis(
    department_id: int | None = Query(default=None),
    zi_id: int | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[GiItem]:
    return hod_service.list_gis(db, department_id=department_id, zi_id=zi_id, search=search, page=page, page_size=page_size)


@router.post("/gis", status_code=status.HTTP_201_CREATED)
def create_gi(
    payload: GiCreateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    gi = hod_service.create_gi(db, actor=user, payload=payload)
    return {"id": gi.id, "gi_code": gi.gi_code, "full_name": gi.full_name}


@router.patch("/gis/{gi_id}")
def update_gi(
    gi_id: int,
    payload: GiUpdateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    gi = hod_service.update_gi(db, actor=user, gi_id=gi_id, payload=payload)
    return {"id": gi.id, "full_name": gi.full_name, "is_active": gi.is_active}


@router.get("/points", response_model=PaginatedResponse[PointItem])
def list_points(
    department_id: int | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[PointItem]:
    return hod_service.list_points(db, department_id=department_id, search=search, page=page, page_size=page_size)


@router.post("/points", status_code=status.HTTP_201_CREATED)
def create_point(
    payload: PointCreateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    pt = hod_service.create_point(db, actor=user, payload=payload)
    return {"id": pt.id, "point_code": pt.point_code, "point_name": pt.point_name}


@router.patch("/points/{point_id}")
def update_point(
    point_id: int,
    payload: PointUpdateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    pt = hod_service.update_point(db, actor=user, point_id=point_id, payload=payload)
    return {"id": pt.id, "point_code": pt.point_code, "is_active": pt.is_active}


@router.post("/allocations", response_model=MessageResponse)
def reassign_allocation(
    payload: AllocationUpdateRequest,
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> MessageResponse:
    hod_service.reassign_point_allocation(
        db, actor=user, point_id=payload.point_id, zi_id=payload.zi_id, gi_id=payload.gi_id
    )
    return MessageResponse(message="Point allocation updated successfully.")


@router.get("/employees", response_model=PaginatedResponse[EmployeeSummaryItem])
def list_employees(
    department_id: int | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[EmployeeSummaryItem]:
    return hod_service.list_employees_overview(
        db, department_id=department_id, search=search, page=page, page_size=page_size
    )


@router.get("/attendance", response_model=PaginatedResponse[AttendanceSummaryItem])
def list_attendance(
    target_date: date | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    department_id: int | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    _user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[AttendanceSummaryItem]:
    return hod_service.list_attendance_overview(
        db,
        target_date=target_date,
        status_filter=status_filter,
        department_id=department_id,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.post("/seed-test-data", status_code=status.HTTP_201_CREATED)
def seed_test_data(
    user: User = Depends(hod_only),
    db: Session = Depends(get_db),
) -> dict:
    """One-click synthetic Indore test data loader for an empty database (HOD-only)."""
    counts = seed_demo_dataset(db, actor=user)
    return {"message": "Sample Indore test data loaded successfully.", "counts": counts}
