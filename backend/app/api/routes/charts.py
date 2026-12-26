"""Charts & GI Performance API route (Part 12 — HOD and ZI scoped)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models import User
from app.schemas.charts import ChartsDashboardResponse
from app.services import charts_service

router = APIRouter(prefix="/charts", tags=["Charts & GI Performance"])


@router.get("/dashboard", response_model=ChartsDashboardResponse)
def charts_dashboard(
    user: User = Depends(require_roles("hod", "zi")),
    db: Session = Depends(get_db),
) -> ChartsDashboardResponse:
    return charts_service.build_charts_dashboard(db, user=user)
