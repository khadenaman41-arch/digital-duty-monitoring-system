"""Project branding settings routes (dynamic project name & subtitle)."""

from __future__ import annotations

import json
from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.config import BACKEND_ROOT, get_settings
from app.db.session import get_db
from app.models import ActivityLog, User

router = APIRouter(prefix="/settings", tags=["Settings"])

DEFAULT_PROJECT_NAME = "Digital Duty Monitoring System"
DEFAULT_PROJECT_SUBTITLE = "Workforce & Attendance Platform"
DEFAULT_TAGLINE = "One Platform. Every Department. Complete Control."


class BrandingResponse(BaseModel):
    project_name: str
    project_subtitle: str
    tagline: str


class BrandingUpdateRequest(BaseModel):
    project_name: str = Field(..., min_length=2, max_length=60)
    project_subtitle: str = Field(default=DEFAULT_PROJECT_SUBTITLE, min_length=1, max_length=80)
    tagline: str = Field(default=DEFAULT_TAGLINE, min_length=1, max_length=140)


def _branding_file_path() -> Path:
    settings = get_settings()
    raw = Path(settings.storage_dir)
    if not raw.is_absolute():
        raw = (BACKEND_ROOT / raw).resolve()
    raw.mkdir(parents=True, exist_ok=True)
    return raw / "branding.json"


def load_branding() -> BrandingResponse:
    path = _branding_file_path()
    if not path.is_file():
        return BrandingResponse(
            project_name=DEFAULT_PROJECT_NAME,
            project_subtitle=DEFAULT_PROJECT_SUBTITLE,
            tagline=DEFAULT_TAGLINE,
        )
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        name = str(data.get("project_name", "")).strip() or DEFAULT_PROJECT_NAME
        subtitle = str(data.get("project_subtitle", "")).strip() or DEFAULT_PROJECT_SUBTITLE
        tagline = str(data.get("tagline", "")).strip() or DEFAULT_TAGLINE
        return BrandingResponse(
            project_name=name[:60],
            project_subtitle=subtitle[:80],
            tagline=tagline[:140],
        )
    except Exception:
        return BrandingResponse(
            project_name=DEFAULT_PROJECT_NAME,
            project_subtitle=DEFAULT_PROJECT_SUBTITLE,
            tagline=DEFAULT_TAGLINE,
        )


def save_branding(payload: BrandingResponse) -> None:
    path = _branding_file_path()
    serialized = json.dumps(payload.model_dump(), indent=2, ensure_ascii=False)
    with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False, suffix=".tmp") as tmp:
        tmp.write(serialized)
        tmp_path = Path(tmp.name)
    tmp_path.replace(path)


@router.get("/branding", response_model=BrandingResponse)
def get_branding() -> BrandingResponse:
    """Return the active project branding name, subtitle, and tagline."""
    return load_branding()


@router.patch("/branding", response_model=BrandingResponse)
def update_branding(
    payload: BrandingUpdateRequest,
    current_user: User = Depends(require_roles("hod")),
    db: Session = Depends(get_db),
) -> BrandingResponse:
    """Allow the HOD to customize the project display name and tagline."""
    name = payload.project_name.strip()
    subtitle = payload.project_subtitle.strip() or DEFAULT_PROJECT_SUBTITLE
    tagline = payload.tagline.strip() or DEFAULT_TAGLINE
    if len(name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Project name must be at least 2 characters.",
        )

    previous = load_branding()
    updated = BrandingResponse(
        project_name=name,
        project_subtitle=subtitle,
        tagline=tagline,
    )
    save_branding(updated)

    db.add(
        ActivityLog(
            user_id=current_user.id,
            user_role=current_user.role,
            action="branding_updated",
            entity_type="settings",
            entity_id="branding",
            details_json={
                "old_project_name": previous.project_name,
                "new_project_name": updated.project_name,
                "new_project_subtitle": updated.project_subtitle,
            },
        )
    )
    db.commit()
    return updated
