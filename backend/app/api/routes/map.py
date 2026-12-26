"""Interactive Map API routes (Part 13 — HOD, ZI, GI scoped)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.map import MapPointItem, MapPointUpdateRequest
from app.services import map_service

router = APIRouter(prefix="/map", tags=["Interactive Map"])
staff_only = require_roles("hod", "zi", "gi")


@router.get("/points", response_model=list[MapPointItem])
def get_points(
    search: str = Query(default=""),
    user: User = Depends(staff_only),
    db: Session = Depends(get_db),
) -> list[MapPointItem]:
    return map_service.list_map_points(db, user=user, search=search)


@router.patch("/points/{point_id}", response_model=MapPointItem)
def edit_point(
    point_id: int,
    payload: MapPointUpdateRequest,
    user: User = Depends(staff_only),
    db: Session = Depends(get_db),
) -> MapPointItem:
    return map_service.update_map_point(db, user=user, point_id=point_id, payload=payload)
