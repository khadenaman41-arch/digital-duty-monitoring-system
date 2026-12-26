"""Offline Attendance & PWA sync API routes (Part 16 — GI only)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.offline import (
    OfflineStatusResponse,
    OfflineSyncRequest,
    OfflineSyncResponse,
)
from app.services import offline_service

router = APIRouter(prefix="/offline", tags=["Offline Sync & PWA"])
gi_only = require_roles("gi")


@router.get("/status", response_model=OfflineStatusResponse)
def status_probe(
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> OfflineStatusResponse:
    return offline_service.get_offline_status(db, user=user)


@router.post("/sync", response_model=OfflineSyncResponse)
def sync_batch(
    payload: OfflineSyncRequest,
    user: User = Depends(gi_only),
    db: Session = Depends(get_db),
) -> OfflineSyncResponse:
    return offline_service.sync_offline_attendance(db, user=user, items=payload.items)
