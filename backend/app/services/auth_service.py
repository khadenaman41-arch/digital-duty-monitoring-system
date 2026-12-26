"""Authentication, first-time HOD setup, lockout, password reset, and activity logging."""

from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    hash_password,
    normalize_login_id,
    validate_login_id,
    validate_password_strength,
    verify_password,
)
from app.models import ActivityLog, User
from app.schemas.auth import ROLE_DASHBOARD_PATHS, UserPublic


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def to_user_public(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        login_id=user.login_id,
        full_name=user.full_name,
        role=user.role,  # type: ignore[arg-type]
        contact_number=user.contact_number,
        is_active=user.is_active,
        last_login_at=_as_utc(user.last_login_at),
        dashboard_path=ROLE_DASHBOARD_PATHS[user.role],
    )


def log_activity(
    db: Session,
    *,
    action: str,
    user: User | None = None,
    user_role: str = "system",
    entity_type: str | None = None,
    entity_id: str | int | None = None,
    details: dict | None = None,
) -> None:
    """Append an immutable activity log entry (never store secrets or hashes)."""
    safe_details = dict(details or {})
    forbidden_terms = ("password", "secret", "token", "hash", "embedding")
    for key in list(safe_details.keys()):
        if any(term in str(key).lower() for term in forbidden_terms):
            raise ValueError(f"Sensitive field '{key}' is not allowed in activity_logs.")
    db.add(
        ActivityLog(
            user_id=user.id if user else None,
            user_role=user.role if user else user_role,
            action=action[:80],
            entity_type=entity_type[:64] if entity_type else None,
            entity_id=str(entity_id)[:64] if entity_id is not None else None,
            details_json=safe_details,
        )
    )


def has_any_hod(db: Session) -> bool:
    count = db.scalar(select(func.count(User.id)).where(User.role == "hod"))
    return bool(count and count > 0)


def setup_initial_hod(
    db: Session,
    *,
    login_id: str,
    full_name: str,
    password: str,
    contact_number: str | None = None,
) -> User:
    if has_any_hod(db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Initial HOD account is already configured. Please use the login page.",
        )

    try:
        clean_login_id = validate_login_id(login_id)
        validate_password_strength(password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    clean_name = full_name.strip()
    if len(clean_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Full name must contain at least 2 characters.",
        )

    if db.scalar(select(User.id).where(User.login_id == clean_login_id)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That User ID is already taken.",
        )

    user = User(
        login_id=clean_login_id,
        full_name=clean_name,
        password_hash=hash_password(password),
        role="hod",
        contact_number=contact_number.strip() if contact_number else None,
        is_active=True,
    )
    db.add(user)
    db.flush()
    log_activity(
        db,
        action="initial_hod_setup",
        user=user,
        entity_type="user",
        entity_id=user.id,
        details={"login_id": user.login_id},
    )
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db: Session, *, login_id: str, password: str) -> User:
    settings = get_settings()
    clean_login_id = normalize_login_id(login_id)
    now = _utc_now()
    generic_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid User ID or password.",
    )

    user = db.scalar(select(User).where(User.login_id == clean_login_id))
    if user is None or not user.is_active:
        # Constant-ish work to reduce timing side-channel for unknown users.
        hash_password("timing-dummy-value-000")
        log_activity(
            db,
            action="login_failure",
            user_role="anonymous",
            entity_type="user",
            details={"reason": "invalid_or_inactive"},
        )
        db.commit()
        raise generic_error

    locked_until = _as_utc(user.locked_until)
    if locked_until and locked_until > now:
        log_activity(
            db,
            action="login_blocked_locked",
            user=user,
            entity_type="user",
            entity_id=user.id,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Account is temporarily locked due to failed login attempts. Please wait and try again.",
        )

    if not verify_password(password, user.password_hash):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= settings.login_max_attempts:
            user.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
            action = "login_locked"
        else:
            action = "login_failure"
        log_activity(
            db,
            action=action,
            user=user,
            entity_type="user",
            entity_id=user.id,
            details={"attempts": user.failed_login_attempts},
        )
        db.commit()
        if action == "login_locked":
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed attempts. Account temporarily locked.",
            )
        raise generic_error

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    log_activity(
        db,
        action="login_success",
        user=user,
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()
    db.refresh(user)
    return user


def change_own_password(
    db: Session,
    *,
    user: User,
    current_password: str,
    new_password: str,
) -> None:
    if not verify_password(current_password, user.password_hash):
        log_activity(
            db,
            action="password_change_failed",
            user=user,
            entity_type="user",
            entity_id=user.id,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    try:
        validate_password_strength(new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if current_password == new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from the current password.",
        )

    user.password_hash = hash_password(new_password)
    log_activity(
        db,
        action="password_changed",
        user=user,
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()


def admin_reset_password(
    db: Session,
    *,
    actor: User,
    target_login_id: str,
    new_password: str,
) -> User:
    if actor.role != "hod":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the HOD can reset another user's password.",
        )
    clean_target = normalize_login_id(target_login_id)
    target = db.scalar(select(User).where(User.login_id == clean_target))
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found.",
        )
    try:
        validate_password_strength(new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    target.password_hash = hash_password(new_password)
    target.failed_login_attempts = 0
    target.locked_until = None
    log_activity(
        db,
        action="password_reset_by_hod",
        user=actor,
        entity_type="user",
        entity_id=target.id,
        details={"target_login_id": target.login_id},
    )
    db.commit()
    return target
