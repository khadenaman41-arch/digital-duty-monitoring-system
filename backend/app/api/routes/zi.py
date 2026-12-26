"""ZI-only REST API routes with strict zone-level data isolation."""

from datetime import date
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.auth import MessageResponse
from app.schemas.hod import PaginatedResponse
from app.schemas.zi import (
    ZiAlertItem,
    ZiAlertStatusRequest,
    ZiAttendanceItem,
    ZiEmployeeItem,
    ZiEmployeeUpdateRequest,
    ZiGiCreateRequest,
    ZiGiItem,
    ZiGiUpdateRequest,
    ZiOverviewResponse,
    ZiPointItem,
    ZiReportCreateRequest,
    ZiReportItem,
)
from app.services import zi_service

router = APIRouter(prefix="/zi", tags=["ZI Dashboard"])
zi_only = require_roles("zi")


@router.get("/overview", response_model=ZiOverviewResponse)
def overview(
    target_date: date | None = Query(default=None),
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> ZiOverviewResponse:
    return zi_service.get_zi_overview(db, user=user, target_date=target_date)


@router.get("/gis", response_model=PaginatedResponse[ZiGiItem])
def gis(
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ZiGiItem]:
    return zi_service.list_zi_gis(db, user=user, search=search, page=page, page_size=page_size)


@router.post("/gis", status_code=status.HTTP_201_CREATED)
def create_gi(
    payload: ZiGiCreateRequest,
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> dict:
    gi = zi_service.create_zi_gi(db, user=user, payload=payload)
    return {"id": gi.id, "gi_code": gi.gi_code, "full_name": gi.full_name}


@router.patch("/gis/{gi_id}")
def update_gi(
    gi_id: int,
    payload: ZiGiUpdateRequest,
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> dict:
    gi = zi_service.update_zi_gi(db, user=user, gi_id=gi_id, payload=payload)
    return {"id": gi.id, "full_name": gi.full_name, "is_active": gi.is_active}


@router.get("/points", response_model=PaginatedResponse[ZiPointItem])
def points(
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ZiPointItem]:
    return zi_service.list_zi_points(db, user=user, search=search, page=page, page_size=page_size)


@router.get("/employees", response_model=PaginatedResponse[ZiEmployeeItem])
def employees(
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ZiEmployeeItem]:
    return zi_service.list_zi_employees(db, user=user, search=search, page=page, page_size=page_size)


@router.patch("/employees/{employee_pk}", response_model=MessageResponse)
def update_employee(
    employee_pk: int,
    payload: ZiEmployeeUpdateRequest,
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> MessageResponse:
    emp = zi_service.update_zi_employee(db, user=user, employee_pk=employee_pk, payload=payload)
    return MessageResponse(message=f"Updated employee '{emp.employee_id}'.")


@router.get("/attendance", response_model=PaginatedResponse[ZiAttendanceItem])
def attendance(
    target_date: date | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ZiAttendanceItem]:
    return zi_service.list_zi_attendance(
        db, user=user, target_date=target_date, status_filter=status_filter, search=search, page=page, page_size=page_size
    )


@router.get("/alerts", response_model=list[ZiAlertItem])
def alerts(user: User = Depends(zi_only), db: Session = Depends(get_db)) -> list[ZiAlertItem]:
    return zi_service.list_zi_alerts(db, user=user)


@router.patch("/alerts/{alert_id}", response_model=MessageResponse)
def update_alert(
    alert_id: int,
    payload: ZiAlertStatusRequest,
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> MessageResponse:
    zi_service.update_zi_alert_status(
        db, user=user, alert_id=alert_id, new_status=payload.status, resolution_note=payload.resolution_note
    )
    return MessageResponse(message="Alert status updated.")


@router.get("/reports", response_model=list[ZiReportItem])
def reports(user: User = Depends(zi_only), db: Session = Depends(get_db)) -> list[ZiReportItem]:
    return zi_service.list_zi_reports(db, user=user)


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def submit_report(
    payload: ZiReportCreateRequest,
    user: User = Depends(zi_only),
    db: Session = Depends(get_db),
) -> dict:
    rep = zi_service.submit_zi_report(db, user=user, payload=payload)
    return {"id": rep.id, "title": rep.title}
