"""GI-only REST API routes with strict point/GI-level data isolation."""

from datetime import date
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.auth import MessageResponse
from app.schemas.gi import (
    GiAlertCreateRequest,
    GiAlertItem,
    GiAttendanceItem,
    GiEmployeeCreateRequest,
    GiEmployeeItem,
    GiEmployeeUpdateRequest,
    GiMarkAbsentRequest,
    GiOverviewResponse,
    GiReportCreateRequest,
    GiReportItem,
)
from app.schemas.hod import PaginatedResponse
from app.services import gi_service

router = APIRouter(prefix="/gi", tags=["GI Dashboard"])
gi_only = require_roles("gi")


@router.get("/overview", response_model=GiOverviewResponse)
def overview(
    target_date: date | None = Query(default=None),
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> GiOverviewResponse:
    return gi_service.get_gi_overview(db, user=user, target_date=target_date)


@router.get("/employees", response_model=PaginatedResponse[GiEmployeeItem])
def employees(
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[GiEmployeeItem]:
    return gi_service.list_gi_employees(db, user=user, search=search, page=page, page_size=page_size)


@router.post("/employees", status_code=status.HTTP_201_CREATED)
def create_employee(
    payload: GiEmployeeCreateRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> dict:
    emp = gi_service.create_gi_employee(db, user=user, payload=payload)
    return {"id": emp.id, "employee_id": emp.employee_id, "full_name": emp.full_name}


@router.patch("/employees/{employee_pk}", response_model=MessageResponse)
def update_employee(
    employee_pk: int,
    payload: GiEmployeeUpdateRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> MessageResponse:
    emp = gi_service.update_gi_employee(db, user=user, employee_pk=employee_pk, payload=payload)
    return MessageResponse(message=f"Updated employee '{emp.employee_id}'.")


@router.post("/attendance/absent", status_code=status.HTTP_201_CREATED)
def mark_absent(
    payload: GiMarkAbsentRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> dict:
    rec = gi_service.mark_absent(
        db,
        user=user,
        employee_pk=payload.employee_pk,
        attendance_date=payload.attendance_date,
        reason=payload.reason,
    )
    return {"id": rec.id, "status": rec.status, "attendance_date": str(rec.attendance_date)}


@router.get("/attendance", response_model=PaginatedResponse[GiAttendanceItem])
def attendance(
    target_date: date | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[GiAttendanceItem]:
    return gi_service.list_gi_attendance(
        db,
        user=user,
        target_date=target_date,
        status_filter=status_filter,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get("/alerts", response_model=list[GiAlertItem])
def alerts(user: User = Depends(gi_only), db: Session = Depends(get_db)) -> list[GiAlertItem]:
    return gi_service.list_gi_alerts(db, user=user)


@router.post("/alerts", status_code=status.HTTP_201_CREATED)
def create_alert(
    payload: GiAlertCreateRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> dict:
    alert = gi_service.create_gi_alert(db, user=user, payload=payload)
    return {"id": alert.id, "title": alert.title, "status": alert.status}


@router.get("/reports", response_model=list[GiReportItem])
def reports(user: User = Depends(gi_only), db: Session = Depends(get_db)) -> list[GiReportItem]:
    return gi_service.list_gi_reports(db, user=user)


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def submit_report(
    payload: GiReportCreateRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> dict:
    rep = gi_service.submit_gi_report(db, user=user, payload=payload)
    return {"id": rep.id, "title": rep.title}
