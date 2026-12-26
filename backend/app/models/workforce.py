"""Workforce, encrypted biometric embeddings, attendance, audit logs, and transfers."""

from datetime import date, datetime
from typing import TYPE_CHECKING, Optional
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.mixins import TimestampMixin, utc_now

if TYPE_CHECKING:
    from app.models.organization import Department, GI, TrafficPoint, ZI


class Employee(Base, TimestampMixin):
    __tablename__ = "employees"
    __table_args__ = (
        CheckConstraint(
            "face_registration_status IN ('pending', 'registered', 'revoked')",
            name="ck_employees_face_status",
        ),
        Index("ix_employees_dept_active", "department_id", "is_active"),
        Index("ix_employees_zi_gi_point", "zi_id", "gi_id", "point_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    contact_number: Mapped[str] = mapped_column(String(15), nullable=False, index=True)
    alternate_contact_number: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    # Tracks old/new number changes, actor, and timestamp for Part 8 Contact Directory.
    contact_number_history: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    designation: Mapped[str] = mapped_column(String(80), default="Team Member", nullable=False)
    joining_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    zi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("zis.id", ondelete="SET NULL"),
        nullable=True,
    )
    gi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("gis.id", ondelete="SET NULL"),
        nullable=True,
    )
    point_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("traffic_points.id", ondelete="SET NULL"),
        nullable=True,
    )
    face_registration_status: Mapped[str] = mapped_column(
        String(20),
        default="pending",
        nullable=False,
    )
    face_consent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    department: Mapped["Department"] = relationship(back_populates="employees")
    face_embeddings: Mapped[list["EmployeeFaceEmbedding"]] = relationship(
        back_populates="employee",
        cascade="all, delete-orphan",
    )
    attendance_records: Mapped[list["Attendance"]] = relationship(back_populates="employee")


class EmployeeFaceEmbedding(Base, TimestampMixin):
    """Encrypted biometric face embeddings (never returned by frontend APIs)."""

    __tablename__ = "employee_face_embeddings"
    __table_args__ = (
        UniqueConstraint("employee_id", "sample_index", name="uq_face_embed_emp_sample"),
        CheckConstraint("sample_index >= 1 AND sample_index <= 20", name="ck_face_sample_index"),
        Index("ix_face_embed_employee_active", "employee_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"),
        nullable=False,
    )
    sample_index: Mapped[int] = mapped_column(Integer, nullable=False)
    # Encrypted ciphertext (e.g., Fernet/AES-GCM). Plaintext embeddings are never stored.
    embedding_ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    encryption_version: Mapped[str] = mapped_column(String(24), default="fernet-v1", nullable=False)
    model_name: Mapped[str] = mapped_column(String(64), default="sface_2021dec", nullable=False)
    quality_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    consent_recorded_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    captured_by_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    employee: Mapped["Employee"] = relationship(back_populates="face_embeddings")


class Attendance(Base, TimestampMixin):
    """Daily attendance records — strictly NO GPS / latitude / longitude columns."""

    __tablename__ = "attendance"
    __table_args__ = (
        UniqueConstraint("employee_id", "attendance_date", name="uq_attendance_emp_date"),
        CheckConstraint(
            "status IN ('present', 'absent', 'half_day')",
            name="ck_attendance_status",
        ),
        CheckConstraint(
            "status = 'absent' OR face_verified = 1 OR face_verified = true",
            name="ck_attendance_face_required_for_present",
        ),
        Index("ix_attendance_date_status", "attendance_date", "status"),
        Index("ix_attendance_dept_date", "department_id", "attendance_date"),
        Index("ix_attendance_gi_date", "marked_by_gi_id", "attendance_date"),
        Index("ix_attendance_point_date", "point_id", "attendance_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    point_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("traffic_points.id", ondelete="SET NULL"),
        nullable=True,
    )
    marked_by_gi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("gis.id", ondelete="SET NULL"),
        nullable=True,
    )
    attendance_date: Mapped[date] = mapped_column(Date, nullable=False)
    marked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    face_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    liveness_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_offline_synced: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), unique=True, nullable=True)

    employee: Mapped["Employee"] = relationship(back_populates="attendance_records")
    audit_logs: Mapped[list["AttendanceAuditLog"]] = relationship(back_populates="attendance")


class AttendanceAuditLog(Base):
    """Immutable audit trail for attendance creation and authorized corrections."""

    __tablename__ = "attendance_audit_logs"
    __table_args__ = (
        Index("ix_att_audit_attendance_id", "attendance_id"),
        Index("ix_att_audit_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    attendance_id: Mapped[int] = mapped_column(
        ForeignKey("attendance.id", ondelete="RESTRICT"),
        nullable=False,
    )
    changed_by_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    old_status: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    new_status: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    attendance: Mapped["Attendance"] = relationship(back_populates="audit_logs")


class StaffTransfer(Base, TimestampMixin):
    """Employee transfer history preserving prior attendance and assignments."""

    __tablename__ = "staff_transfers"
    __table_args__ = (
        Index("ix_transfers_employee_date", "employee_id", "transfer_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    from_department_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    to_department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False
    )
    from_zi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("zis.id", ondelete="SET NULL"), nullable=True
    )
    to_zi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("zis.id", ondelete="SET NULL"), nullable=True
    )
    from_gi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("gis.id", ondelete="SET NULL"), nullable=True
    )
    to_gi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("gis.id", ondelete="SET NULL"), nullable=True
    )
    from_point_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("traffic_points.id", ondelete="SET NULL"), nullable=True
    )
    to_point_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("traffic_points.id", ondelete="SET NULL"), nullable=True
    )
    transfer_date: Mapped[date] = mapped_column(Date, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    transferred_by_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
