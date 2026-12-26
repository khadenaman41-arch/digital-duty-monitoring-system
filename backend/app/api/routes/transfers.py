"""Staff Transfer Management API routes (Part 14 — HOD/ZI write, GI read-only)."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.transfers import (
    PaginatedTransfersResponse,
    StaffTransferCreateRequest,
    StaffTransferItem,
    TransferOptionsResponse,
)
from app.services import transfer_service

router = APIRouter(prefix="/transfers", tags=["Staff Transfers"])
all_staff = require_roles("hod", "zi", "gi")
transfer_managers = require_roles("hod", "zi")


@router.get("/options", response_model=TransferOptionsResponse)
def get_options(
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> TransferOptionsResponse:
    return transfer_service.get_transfer_options(db, user=user)


@router.get("", response_model=PaginatedTransfersResponse)
def list_transfers(
    search: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(all_staff),
    db: Session = Depends(get_db),
) -> PaginatedTransfersResponse:
    return transfer_service.list_transfers(
        db,
        user=user,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=StaffTransferItem, status_code=status.HTTP_201_CREATED)
def execute_transfer(
    payload: StaffTransferCreateRequest,
    user: User = Depends(transfer_managers),
    db: Session = Depends(get_db),
) -> StaffTransferItem:
    return transfer_service.create_transfer(db, user=user, payload=payload)
