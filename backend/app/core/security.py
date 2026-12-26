"""Password hashing (PBKDF2-HMAC-SHA256) and HS256 JWT helpers.

Uses Python standard library crypto primitives (`hashlib`, `hmac`, `secrets`, `base64`)
for zero native-DLL issues on Windows and full RFC 7519 HS256 JWT interoperability.
"""

import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from typing import Any

from app.core.config import get_settings

PBKDF2_ALGORITHM = "pbkdf2_sha256"
PBKDF2_ITERATIONS = 600_000
LOGIN_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{3,64}$")
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 1024


def normalize_login_id(login_id: str) -> str:
    return (login_id or "").strip().lower()


def validate_login_id(login_id: str) -> str:
    cleaned = normalize_login_id(login_id)
    if not LOGIN_ID_PATTERN.fullmatch(cleaned):
        raise ValueError(
            "User ID must be 3-64 characters using letters, numbers, '.', '_' or '-'."
        )
    return cleaned


def validate_password_strength(password: str) -> None:
    if not isinstance(password, str) or not (MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH):
        raise ValueError(f"Password must be between {MIN_PASSWORD_LENGTH} and {MAX_PASSWORD_LENGTH} characters.")
    has_upper = any(ch.isupper() for ch in password)
    has_lower = any(ch.islower() for ch in password)
    has_digit = any(ch.isdigit() for ch in password)
    if not (has_upper and has_lower and has_digit):
        raise ValueError(
            "Password must contain at least one uppercase letter, one lowercase letter, and one digit."
        )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    return f"{PBKDF2_ALGORITHM}${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not password or not stored_hash:
        return False
    try:
        algo, iter_str, salt_hex, hash_hex = stored_hash.split("$", 3)
        if algo != PBKDF2_ALGORITHM:
            return False
        iterations = int(iter_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, TypeError):
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def create_access_token(user_id: int, login_id: str, role: str, expires_minutes: int | None = None) -> tuple[str, int]:
    settings = get_settings()
    secret = settings.validated_jwt_secret.encode("utf-8")
    now = int(time.time())
    ttl_seconds = int((expires_minutes or settings.jwt_expire_minutes) * 60)
    exp = now + ttl_seconds

    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": str(user_id),
        "login_id": login_id,
        "role": role,
        "iat": now,
        "exp": exp,
        "jti": secrets.token_hex(12),
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(secret, signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}", exp


def create_ws_ticket(
    user_id: int,
    login_id: str,
    role: str,
    *,
    purpose: str,
    employee_pk: int,
    extra: dict[str, Any] | None = None,
    expires_seconds: int = 90,
) -> tuple[str, int]:
    """Create a short-lived HS256 WebSocket ticket scoped to one user, employee, and flow."""
    settings = get_settings()
    secret = settings.validated_jwt_secret.encode("utf-8")
    now = int(time.time())
    exp = now + int(expires_seconds)

    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "login_id": login_id,
        "role": role,
        "token_use": "ws_ticket",
        "purpose": purpose,
        "employee_pk": int(employee_pk),
        "iat": now,
        "exp": exp,
        "jti": secrets.token_hex(12),
    }
    if extra:
        payload.update(extra)
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(secret, signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}", exp


def decode_ws_ticket(token: str, *, expected_purpose: str) -> dict[str, Any]:
    """Validate a short-lived WebSocket ticket and reject regular session JWTs."""
    payload = _decode_hs256_jwt(token)
    if payload.get("token_use") != "ws_ticket":
        raise ValueError("Invalid ticket type.")
    if payload.get("purpose") != expected_purpose:
        raise ValueError("Ticket purpose mismatch.")
    if not payload.get("employee_pk"):
        raise ValueError("Ticket missing employee scope.")
    return payload


def _decode_hs256_jwt(token: str) -> dict[str, Any]:
    settings = get_settings()
    secret = settings.validated_jwt_secret.encode("utf-8")
    if not token or not isinstance(token, str):
        raise ValueError("Missing authentication token.")
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Malformed authentication token.")
    h_b64, p_b64, s_b64 = parts
    try:
        header = json.loads(_b64url_decode(h_b64).decode("utf-8"))
        if header.get("alg") != "HS256":
            raise ValueError("Unsupported token algorithm.")
        actual_sig = _b64url_decode(s_b64)
    except (ValueError, TypeError, json.JSONDecodeError) as exc:
        raise ValueError("Invalid token encoding.") from exc

    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(secret, signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(actual_sig, expected_sig):
        raise ValueError("Invalid token signature.")

    try:
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except (ValueError, json.JSONDecodeError) as exc:
        raise ValueError("Invalid token payload.") from exc

    if int(payload.get("exp", 0)) <= int(time.time()):
        raise ValueError("Session expired. Please sign in again.")
    if not payload.get("sub") or not payload.get("role"):
        raise ValueError("Token missing required claims.")
    return payload


def decode_access_token(token: str) -> dict[str, Any]:
    payload = _decode_hs256_jwt(token)
    if payload.get("token_use") == "ws_ticket":
        raise ValueError("WebSocket tickets cannot be used for REST requests.")
    return payload
