"""Unified Emergency Alert API routes (Part 15 — HOD, ZI, GI scoped)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.alerts import (
    AlertOptionsResponse,
    EmergencyAlertCreateRequest,
    EmergencyAlertItem,
    EmergencyAlertStatusRequest,
    PaginatedAlertsResponse,
)
from app.services import alert_service

router = APIRouter(prefix="/alerts", tags=["Emergency Alerts"])
all_staff = require_roles("hod", "zi", "gi")
status_managers = require_roles("hod", "zi")


@router.get("/options", response_model=AlertOptionsResponse)
def get_options(
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> AlertOptionsResponse:
    return alert_service.get_alert_options(db, user=user)


@router.get("", response_model=PaginatedAlertsResponse)
def list_alerts(
    search: str = Query(default=""),
    priority: str = Query(default=""),
    status_filter: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=15, ge=1, le=100),
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> PaginatedAlertsResponse:
    return alert_service.list_alerts(
        db,
        user=user,
        search=search,
        priority=priority,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=EmergencyAlertItem, status_code=status.HTTP_201_CREATED)
def raise_alert(
    payload: EmergencyAlertCreateRequest,
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> EmergencyAlertItem:
    return alert_service.create_alert(db, user=user, payload=payload)


@router.patch("/{alert_id}/status", response_model=EmergencyAlertItem)
def change_status(
    alert_id: int,
    payload: EmergencyAlertStatusRequest,
    user: User = Depends(status_managers),
    db: Session = Depends(get_db),
) -> EmergencyAlertItem:
    return alert_service.update_alert_status(db, user=user, alert_id=alert_id, payload=payload)
