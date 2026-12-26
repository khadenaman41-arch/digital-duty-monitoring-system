"""Role-scoped Attendance Reports preview + real PDF/XLSX download endpoints (Part 11)."""

from datetime import date
import re
from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.api.routes.settings import load_branding
from app.db.session import get_db
from app.models import User
from app.schemas.reports import AttendanceReportPreview, ReportPeriod
from app.services import report_service

router = APIRouter(prefix="/reports", tags=["Attendance Reports"])
staff_only = require_roles("hod", "zi", "gi")


@router.get("/preview", response_model=AttendanceReportPreview)
def preview_report(
    period: ReportPeriod = Query(default="monthly"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    department_id: int | None = Query(default=None),
    zi_id: int | None = Query(default=None),
    gi_id: int | None = Query(default=None),
    point_id: int | None = Query(default=None),
    employee_pk: int | None = Query(default=None),
    user: User = Depends(staff_only),
    db: Session = Depends(get_db),
) -> AttendanceReportPreview:
    return report_service.build_report_data(
        db,
        user=user,
        period=period,
        start_date=start_date,
        end_date=end_date,
        department_id=department_id,
        zi_id=zi_id,
        gi_id=gi_id,
        point_id=point_id,
        employee_pk=employee_pk,
    )


@router.get("/export/xlsx")
def export_xlsx(
    period: ReportPeriod = Query(default="monthly"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    department_id: int | None = Query(default=None),
    zi_id: int | None = Query(default=None),
    gi_id: int | None = Query(default=None),
    point_id: int | None = Query(default=None),
    employee_pk: int | None = Query(default=None),
    user: User = Depends(staff_only),
    db: Session = Depends(get_db),
) -> Response:
    preview = report_service.build_report_data(
        db, user=user, period=period, start_date=start_date, end_date=end_date,
        department_id=department_id, zi_id=zi_id, gi_id=gi_id, point_id=point_id, employee_pk=employee_pk,
    )
    content = report_service.generate_xlsx_bytes(preview)
    report_service.record_report_download(db, user=user, preview=preview, file_format="xlsx")
    slug = re.sub(r"[^a-z0-9]+", "_", load_branding().project_name.lower()).strip("_") or "ddms"
    filename = f"{slug}_attendance_{preview.start_date}_{preview.end_date}.xlsx"
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/pdf")
def export_pdf(
    period: ReportPeriod = Query(default="monthly"),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    department_id: int | None = Query(default=None),
    zi_id: int | None = Query(default=None),
    gi_id: int | None = Query(default=None),
    point_id: int | None = Query(default=None),
    employee_pk: int | None = Query(default=None),
    user: User = Depends(staff_only),
    db: Session = Depends(get_db),
) -> Response:
    preview = report_service.build_report_data(
        db, user=user, period=period, start_date=start_date, end_date=end_date,
        department_id=department_id, zi_id=zi_id, gi_id=gi_id, point_id=point_id, employee_pk=employee_pk,
    )
    content = report_service.generate_pdf_bytes(preview)
    report_service.record_report_download(db, user=user, preview=preview, file_format="pdf")
    slug = re.sub(r"[^a-z0-9]+", "_", load_branding().project_name.lower()).strip("_") or "ddms"
    filename = f"{slug}_attendance_{preview.start_date}_{preview.end_date}.pdf"
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
