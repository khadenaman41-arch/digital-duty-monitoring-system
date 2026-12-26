"""Pydantic schemas for authentication, first-time HOD setup, and password management."""

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

UserRole = Literal["hod", "zi", "gi"]

ROLE_DASHBOARD_PATHS: dict[str, str] = {
    "hod": "/dashboard/hod",
    "zi": "/dashboard/zi",
    "gi": "/dashboard/gi",
}


class SetupStatusResponse(BaseModel):
    needs_setup: bool


class InitialHodSetupRequest(BaseModel):
    login_id: str = Field(..., min_length=3, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=10, max_length=1024)
    contact_number: str | None = Field(default=None, max_length=15)


class LoginRequest(BaseModel):
    login_id: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=1024)


class UserPublic(BaseModel):
    id: int
    login_id: str
    full_name: str
    role: UserRole
    contact_number: str | None = None
    is_active: bool
    last_login_at: datetime | None = None
    dashboard_path: str


class AuthResponse(BaseModel):
    user: UserPublic
    redirect_to: str
    expires_at: int
    access_token: str | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=1024)
    new_password: str = Field(..., min_length=10, max_length=1024)


class AdminResetPasswordRequest(BaseModel):
    target_login_id: str = Field(..., min_length=3, max_length=64)
    new_password: str = Field(..., min_length=10, max_length=1024)


class MessageResponse(BaseModel):
    message: str


class RoleAccessResponse(BaseModel):
    authorized: bool
    role: UserRole
    login_id: str
    message: str
