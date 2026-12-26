"""Health-check endpoints for verifying API and database readiness."""

from datetime import datetime, timezone
from fastapi import APIRouter, Response, status

from app.core.config import get_settings
from app.db.session import check_database_connection
from app.schemas.health import DatabaseStatus, HealthResponse

router = APIRouter(tags=["Health"])


def _build_health_payload(response: Response) -> HealthResponse:
    settings = get_settings()
    db_status = check_database_connection()
    is_healthy = bool(db_status["connected"])
    if not is_healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return HealthResponse(
        status="ok" if is_healthy else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.environment,
        timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        database=DatabaseStatus(**db_status),
    )


@router.get("/health", response_model=HealthResponse, summary="Service and database health check")
def health_check(response: Response) -> HealthResponse:
    return _build_health_payload(response)
