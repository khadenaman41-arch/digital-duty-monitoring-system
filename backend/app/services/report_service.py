"""Role-scoped Attendance Reports & genuine PDF / XLSX generator (Part 11).

Uses `openpyxl` for genuine XLSX workbooks and `reportlab` for PDF documents.
Biometric data is NEVER exported. Authorized staff receive employee contact numbers.
"""

from datetime import date, timedelta
from html import escape
from io import BytesIO
from fastapi import HTTPException
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.routes.settings import load_branding
from app.models import (
    Attendance,
    Department,
    Employee,
    GI,
    Report,
    TrafficPoint,
    User,
    ZI,
)
from app.schemas.reports import AttendanceReportPreview, ReportRow, ReportStats
from app.services.auth_service import log_activity
from app.services.employee_service import _resolve_scope

EXPORT_HEADERS = (
    "Employee ID",
    "Employee Name",
    "Contact Number",
    "Department",
    "Point ID",
    "GI Name",
    "ZI Name",
    "Attendance Date",
    "Attendance Status",
    "Attendance Time",
)


def resolve_dates(
    period: str, start_date: date | None, end_date: date | None
) -> tuple[date, date]:
    today = date.today()
    if period == "daily":
        d = start_date or today
        return d, d
    if period == "weekly":
        end_d = end_date or today
        return end_d - timedelta(days=6), end_d
    if period == "monthly":
        ref = end_date or today
        return ref.replace(day=1), ref
    start_d = start_date or (today - timedelta(days=29))
    end_d = end_date or today
    if start_d > end_d:
        raise HTTPException(status_code=400, detail="Start date must be on or before end date.")
    return start_d, end_d


def build_report_data(
    db: Session,
    *,
    user: User,
    period: str = "monthly",
    start_date: date | None = None,
    end_date: date | None = None,
    department_id: int | None = None,
    zi_id: int | None = None,
    gi_id: int | None = None,
    point_id: int | None = None,
    employee_pk: int | None = None,
) -> AttendanceReportPreview:
    role, sc_dept, sc_zi, sc_gi = _resolve_scope(db, user)
    start_d, end_d = resolve_dates(period, start_date, end_date)

    emp_count_stmt = select(func.count(Employee.id)).where(Employee.is_active.is_(True))
    stmt = (
        select(
            Attendance,
            Employee.employee_id,
            Employee.full_name,
            Employee.contact_number,
            Department.name,
            TrafficPoint.point_code,
            GI.full_name,
            ZI.full_name,
        )
        .join(Employee, Employee.id == Attendance.employee_id)
        .join(Department, Department.id == Attendance.department_id)
        .outerjoin(TrafficPoint, TrafficPoint.id == Attendance.point_id)
        .outerjoin(GI, GI.id == Employee.gi_id)
        .outerjoin(ZI, ZI.id == Employee.zi_id)
        .where(Attendance.attendance_date.between(start_d, end_d))
    )

    # Mandatory RBAC scope lock
    if role == "zi":
        stmt = stmt.where(Employee.zi_id == sc_zi)
        emp_count_stmt = emp_count_stmt.where(Employee.zi_id == sc_zi)
    elif role == "gi":
        stmt = stmt.where(Employee.gi_id == sc_gi)
        emp_count_stmt = emp_count_stmt.where(Employee.gi_id == sc_gi)

    # Optional authorized filters
    if department_id is not None and role == "hod":
        stmt = stmt.where(Attendance.department_id == department_id)
        emp_count_stmt = emp_count_stmt.where(Employee.department_id == department_id)
    if zi_id is not None and role == "hod":
        stmt = stmt.where(Employee.zi_id == zi_id)
        emp_count_stmt = emp_count_stmt.where(Employee.zi_id == zi_id)
    if gi_id is not None and role in ("hod", "zi"):
        stmt = stmt.where(Employee.gi_id == gi_id)
        emp_count_stmt = emp_count_stmt.where(Employee.gi_id == gi_id)
    if point_id is not None:
        stmt = stmt.where(Attendance.point_id == point_id)
        emp_count_stmt = emp_count_stmt.where(Employee.point_id == point_id)
    if employee_pk is not None:
        stmt = stmt.where(Attendance.employee_id == employee_pk)

    raw_rows = db.execute(
        stmt.order_by(Attendance.attendance_date.desc(), Employee.employee_id).limit(5000)
    ).all()
    total_employees = int(db.scalar(emp_count_stmt) or 0)

    present = sum(1 for a, *_ in raw_rows if a.status == "present")
    absent = sum(1 for a, *_ in raw_rows if a.status == "absent")
    half_day = sum(1 for a, *_ in raw_rows if a.status == "half_day")
    total_records = len(raw_rows)
    effective_present = present + (half_day * 0.5)
    pct = round((effective_present / total_records) * 100.0, 1) if total_records > 0 else 0.0

    rows = [
        ReportRow(
            employee_id=emp_code,
            employee_name=emp_name,
            contact_number=emp_contact or "—",
            department=d_name,
            point_id=p_code or "—",
            gi_name=g_name or "—",
            zi_name=z_name or "—",
            attendance_date=str(a.attendance_date),
            attendance_status=a.status.replace("_", " ").title(),
            attendance_time=a.marked_at.strftime("%H:%M:%S"),
        )
        for a, emp_code, emp_name, emp_contact, d_name, p_code, g_name, z_name in raw_rows
    ]

    return AttendanceReportPreview(
        period=period,
        start_date=start_d,
        end_date=end_d,
        stats=ReportStats(
            total_employees=total_employees,
            total_records=total_records,
            present=present,
            absent=absent,
            half_day=half_day,
            attendance_percentage=pct,
        ),
        rows=rows,
    )


def generate_xlsx_bytes(preview: AttendanceReportPreview) -> bytes:
    """Create a genuine styled Excel (.xlsx) workbook using openpyxl."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Attendance Report"

    header_fill = PatternFill(start_color="0F2544", end_color="0F2544", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    project_name = load_branding().project_name
    ws.append([f"{project_name} Attendance Report", f"Period: {preview.start_date} to {preview.end_date}"])
    ws["A1"].font = Font(bold=True, size=13, color="0F2544")
    ws.append(
        [
            f"Total Employees: {preview.stats.total_employees}",
            f"Present: {preview.stats.present}",
            f"Absent: {preview.stats.absent}",
            f"Half Day: {preview.stats.half_day}",
            f"Attendance %: {preview.stats.attendance_percentage}%",
        ]
    )
    ws.append([])
    ws.append(list(EXPORT_HEADERS))
    for col_idx in range(1, len(EXPORT_HEADERS) + 1):
        cell = ws.cell(row=4, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for row in preview.rows:
        ws.append(
            [
                row.employee_id,
                row.employee_name,
                row.contact_number,
                row.department,
                row.point_id,
                row.gi_name,
                row.zi_name,
                row.attendance_date,
                row.attendance_status,
                row.attendance_time,
            ]
        )

    for col in ws.columns:
        max_len = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(max_len + 2, 12), 34)

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def generate_pdf_bytes(preview: AttendanceReportPreview) -> bytes:
    """Create a styled landscape PDF report using reportlab."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(letter),
        leftMargin=0.35 * inch,
        rightMargin=0.35 * inch,
        topMargin=0.45 * inch,
        bottomMargin=0.4 * inch,
    )
    styles = getSampleStyleSheet()
    hdr_style = ParagraphStyle("NxHdr", parent=styles["Heading5"], textColor=colors.white, fontSize=7.5, leading=9.5)
    cell_style = ParagraphStyle("NxCell", parent=styles["BodyText"], fontSize=7, leading=8.5)

    data = [[Paragraph(escape(h), hdr_style) for h in EXPORT_HEADERS]]
    for row in preview.rows:
        vals = [
            row.employee_id,
            row.employee_name,
            row.contact_number,
            row.department,
            row.point_id,
            row.gi_name,
            row.zi_name,
            row.attendance_date,
            row.attendance_status,
            row.attendance_time,
        ]
        data.append([Paragraph(escape(str(v)), cell_style) for v in vals])

    # Landscape letter usable width (~10.3 in) distributed cleanly across 10 columns
    col_widths = [
        0.95 * inch,  # Employee ID
        1.35 * inch,  # Employee Name
        1.05 * inch,  # Contact Number
        1.10 * inch,  # Department
        0.65 * inch,  # Point ID
        1.05 * inch,  # GI Name
        1.05 * inch,  # ZI Name
        0.95 * inch,  # Attendance Date
        1.10 * inch,  # Attendance Status
        1.05 * inch,  # Attendance Time
    ]
    table = LongTable(data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F2544")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#CBD5E1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F1F5F9")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
            ]
        )
    )
    subtitle = (
        f"Period: {preview.start_date} to {preview.end_date} | "
        f"Employees: {preview.stats.total_employees} | "
        f"Present: {preview.stats.present} | Absent: {preview.stats.absent} | "
        f"Half Day: {preview.stats.half_day} | Attendance: {preview.stats.attendance_percentage}%"
    )
    project_name = load_branding().project_name
    story = [
        Paragraph(f"{escape(project_name)} Attendance Report", styles["Title"]),
        Spacer(1, 0.06 * inch),
        Paragraph(escape(subtitle), styles["BodyText"]),
        Spacer(1, 0.14 * inch),
        table,
    ]
    doc.build(story)
    return buf.getvalue()


def record_report_download(db: Session, *, user: User, preview: AttendanceReportPreview, file_format: str) -> None:
    role, sc_dept, sc_zi, sc_gi = _resolve_scope(db, user)
    dept_id = sc_dept
    if dept_id is None:
        first_dept = db.scalar(select(Department.id).order_by(Department.id))
        dept_id = first_dept
    if dept_id is not None:
        db.add(
            Report(
                title=f"Attendance Report ({preview.period.title()})",
                report_type=f"attendance_{preview.period}",
                period_start=preview.start_date,
                period_end=preview.end_date,
                file_format=file_format,
                storage_path="",
                department_id=dept_id,
                zi_id=sc_zi if role == "zi" else None,
                gi_id=sc_gi if role == "gi" else None,
                submitted_by_user_id=user.id,
            )
        )
    log_activity(
        db,
        action=f"report_exported_{file_format}",
        user=user,
        entity_type="report",
        details={"period": preview.period, "rows": len(preview.rows)},
    )
    db.commit()
