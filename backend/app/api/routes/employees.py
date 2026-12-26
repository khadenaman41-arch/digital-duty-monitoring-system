"""Shared role-scoped Employee Management & Contact Directory API routes (Part 8)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.employees import (
    DirectoryFilterOptions,
    EmployeeCreatePayload,
    EmployeeDirectoryItem,
    EmployeeHistoryResponse,
    EmployeeUpdatePayload,
)
from app.schemas.hod import PaginatedResponse
from app.services import employee_service

router = APIRouter(prefix="/employees", tags=["Employees & Contact Directory"])
any_staff = require_roles("hod", "zi", "gi")
zi_or_gi_only = require_roles("zi", "gi")


@router.get("/filters", response_model=DirectoryFilterOptions)
def filter_options(
    user: User = Depends(any_staff),
    db: Session = Depends(get_db),
) -> DirectoryFilterOptions:
    return employee_service.get_filter_options(db, user=user)


@router.get("", response_model=PaginatedResponse[EmployeeDirectoryItem])
def list_employees(
    search: str = Query(default=""),
    designation: str = Query(default=""),
    department_id: int | None = Query(default=None),
    zi_id: int | None = Query(default=None),
    gi_id: int | None = Query(default=None),
    point_id: int | None = Query(default=None),
    active_only: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(any_staff),
    db: Session = Depends(get_db),
) -> PaginatedResponse[EmployeeDirectoryItem]:
    return employee_service.list_directory(
        db,
        user=user,
        search=search,
        designation=designation,
        department_id=department_id,
        zi_id=zi_id,
        gi_id=gi_id,
        point_id=point_id,
        active_only=active_only,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=EmployeeDirectoryItem, status_code=status.HTTP_201_CREATED)
def create_employee(
    payload: EmployeeCreatePayload,
    user: User = Depends(zi_or_gi_only),
    db: Session = Depends(get_db),
) -> EmployeeDirectoryItem:
    return employee_service.create_employee(db, user=user, payload=payload)


@router.get("/{employee_pk}/history", response_model=EmployeeHistoryResponse)
def employee_history(
    employee_pk: int,
    user: User = Depends(any_staff),
    db: Session = Depends(get_db),
) -> EmployeeHistoryResponse:
    return employee_service.get_employee_detail(db, user=user, employee_pk=employee_pk)


@router.patch("/{employee_pk}", response_model=EmployeeDirectoryItem)
def update_employee(
    employee_pk: int,
    payload: EmployeeUpdatePayload,
    user: User = Depends(any_staff),
    db: Session = Depends(get_db),
) -> EmployeeDirectoryItem:
    return employee_service.update_employee(db, user=user, employee_pk=employee_pk, payload=payload)
