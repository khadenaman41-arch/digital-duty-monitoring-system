"""Digital Duty Monitoring System FastAPI application entry point."""

from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.alerts import router as alerts_router
from app.api.routes.attendance import router as attendance_router
from app.api.routes.auth import router as auth_router
from app.api.routes.charts import router as charts_router
from app.api.routes.employees import router as employees_router
from app.api.routes.face_ws import router as face_ws_router
from app.api.routes.faces import router as faces_router
from app.api.routes.gi import router as gi_router
from app.api.routes.health import router as health_router
from app.api.routes.hod import router as hod_router
from app.api.routes.map import router as map_router
from app.api.routes.notifications import router as notifications_router
from app.api.routes.offline import router as offline_router
from app.api.routes.reports import router as reports_router
from app.api.routes.settings import router as settings_router
from app.api.routes.transfers import router as transfers_router
from app.api.routes.zi import router as zi_router
from app.core.config import get_settings
from app.db.session import check_database_connection, engine

logger = logging.getLogger("nexora.api")
settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db_check = check_database_connection()
    if db_check["connected"]:
        logger.info("Digital Duty Monitoring System database ready (%s)", db_check["dialect"])
    else:
        logger.error("Digital Duty Monitoring System database check failed (%s)", db_check.get("error_type"))
    yield
    engine.dispose()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="One Platform. Every Department. Complete Control.",
    docs_url="/docs" if settings.environment.lower() != "production" else None,
    redoc_url="/redoc" if settings.environment.lower() != "production" else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.get("/", tags=["Root"])
def root() -> dict[str, str]:
    return {
        "name": settings.app_name,
        "tagline": "One Platform. Every Department. Complete Control.",
        "health": f"{settings.api_v1_prefix}/health",
    }


# Convenience root health check + versioned API v1 health check
app.include_router(health_router)
app.include_router(health_router, prefix=settings.api_v1_prefix)
app.include_router(auth_router, prefix=settings.api_v1_prefix)
app.include_router(hod_router, prefix=settings.api_v1_prefix)
app.include_router(zi_router, prefix=settings.api_v1_prefix)
app.include_router(gi_router, prefix=settings.api_v1_prefix)
app.include_router(employees_router, prefix=settings.api_v1_prefix)
app.include_router(faces_router, prefix=settings.api_v1_prefix)
app.include_router(face_ws_router, prefix=settings.api_v1_prefix)
app.include_router(attendance_router, prefix=settings.api_v1_prefix)
app.include_router(reports_router, prefix=settings.api_v1_prefix)
app.include_router(charts_router, prefix=settings.api_v1_prefix)
app.include_router(map_router, prefix=settings.api_v1_prefix)
app.include_router(transfers_router, prefix=settings.api_v1_prefix)
app.include_router(alerts_router, prefix=settings.api_v1_prefix)
app.include_router(offline_router, prefix=settings.api_v1_prefix)
app.include_router(notifications_router, prefix=settings.api_v1_prefix)
app.include_router(settings_router, prefix=settings.api_v1_prefix)
