"""Authentication, first-time HOD setup, logout, password reset, and role-guard routes."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import get_settings
from app.core.security import create_access_token
from app.db.session import get_db
from app.models import User
from app.schemas.auth import (
    AdminResetPasswordRequest,
    AuthResponse,
    ChangePasswordRequest,
    InitialHodSetupRequest,
    LoginRequest,
    MessageResponse,
    ROLE_DASHBOARD_PATHS,
    RoleAccessResponse,
    SetupStatusResponse,
    UserPublic,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _set_auth_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=token,
        max_age=settings.jwt_expire_minutes * 60,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        path="/",
    )


def _clear_auth_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=settings.auth_cookie_name,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        path="/",
    )


@router.get("/setup-status", response_model=SetupStatusResponse)
def setup_status(db: Session = Depends(get_db)) -> SetupStatusResponse:
    return SetupStatusResponse(needs_setup=not auth_service.has_any_hod(db))


@router.post("/setup-hod", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def setup_hod(
    payload: InitialHodSetupRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = auth_service.setup_initial_hod(
        db,
        login_id=payload.login_id,
        full_name=payload.full_name,
        password=payload.password,
        contact_number=payload.contact_number,
    )
    token, exp = create_access_token(user.id, user.login_id, user.role)
    _set_auth_cookie(response, token)
    return AuthResponse(
        user=auth_service.to_user_public(user),
        redirect_to=ROLE_DASHBOARD_PATHS[user.role],
        expires_at=exp,
    )


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = auth_service.authenticate_user(
        db,
        login_id=payload.login_id,
        password=payload.password,
    )
    token, exp = create_access_token(user.id, user.login_id, user.role)
    _set_auth_cookie(response, token)
    return AuthResponse(
        user=auth_service.to_user_public(user),
        redirect_to=ROLE_DASHBOARD_PATHS[user.role],
        expires_at=exp,
    )


@router.post("/logout", response_model=MessageResponse)
def logout(response: Response, db: Session = Depends(get_db)) -> MessageResponse:
    _clear_auth_cookie(response)
    auth_service.log_activity(db, action="logout", user_role="session", entity_type="auth")
    db.commit()
    return MessageResponse(message="Signed out successfully.")


@router.get("/me", response_model=UserPublic)
def me(current_user: User = Depends(get_current_user)) -> UserPublic:
    return auth_service.to_user_public(current_user)


@router.post("/change-password", response_model=MessageResponse)
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    auth_service.change_own_password(
        db,
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return MessageResponse(message="Password updated successfully.")


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(
    payload: AdminResetPasswordRequest,
    current_user: User = Depends(require_roles("hod")),
    db: Session = Depends(get_db),
) -> MessageResponse:
    target = auth_service.admin_reset_password(
        db,
        actor=current_user,
        target_login_id=payload.target_login_id,
        new_password=payload.new_password,
    )
    return MessageResponse(message=f"Password reset for '{target.login_id}'.")


@router.get("/access/hod", response_model=RoleAccessResponse)
def check_hod_access(current_user: User = Depends(require_roles("hod"))) -> RoleAccessResponse:
    return RoleAccessResponse(
        authorized=True,
        role="hod",
        login_id=current_user.login_id,
        message="HOD dashboard access verified.",
    )


@router.get("/access/zi", response_model=RoleAccessResponse)
def check_zi_access(current_user: User = Depends(require_roles("zi"))) -> RoleAccessResponse:
    return RoleAccessResponse(
        authorized=True,
        role="zi",
        login_id=current_user.login_id,
        message="ZI dashboard access verified.",
    )


@router.get("/access/gi", response_model=RoleAccessResponse)
def check_gi_access(current_user: User = Depends(require_roles("gi"))) -> RoleAccessResponse:
    return RoleAccessResponse(
        authorized=True,
        role="gi",
        login_id=current_user.login_id,
        message="GI dashboard access verified.",
    )
