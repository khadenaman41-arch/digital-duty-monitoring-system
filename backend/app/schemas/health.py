"""Health check response schemas."""

from pydantic import BaseModel


class DatabaseStatus(BaseModel):
    connected: bool
    dialect: str
    error_type: str | None = None


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    timestamp: str
    database: DatabaseStatus
