"""Organizational hierarchy tables: departments, zis, gis, traffic_points, point_allocations."""

from datetime import datetime
from typing import TYPE_CHECKING, Optional
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base
from app.models.mixins import TimestampMixin, utc_now

if TYPE_CHECKING:
    from app.models.auth import User
    from app.models.workforce import Employee


class Department(Base, TimestampMixin):
    __tablename__ = "departments"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'inactive', 'archived')", name="ck_departments_status"),
        Index("ix_departments_status", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    archived_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    zis: Mapped[list["ZI"]] = relationship(back_populates="department")
    gis: Mapped[list["GI"]] = relationship(back_populates="department")
    points: Mapped[list["TrafficPoint"]] = relationship(back_populates="department")
    employees: Mapped[list["Employee"]] = relationship(back_populates="department")


class ZI(Base, TimestampMixin):
    __tablename__ = "zis"
    __table_args__ = (
        Index("ix_zis_department_active", "department_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    zi_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        unique=True,
        nullable=True,
    )
    contact_number: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    zone_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    department: Mapped["Department"] = relationship(back_populates="zis")
    user: Mapped[Optional["User"]] = relationship(back_populates="zi_profile")
    gis: Mapped[list["GI"]] = relationship(back_populates="zi")
    allocations: Mapped[list["PointAllocation"]] = relationship(back_populates="zi")


class GI(Base, TimestampMixin):
    __tablename__ = "gis"
    __table_args__ = (
        Index("ix_gis_department_zi", "department_id", "zi_id"),
        Index("ix_gis_active", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    gi_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    zi_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("zis.id", ondelete="SET NULL"),
        nullable=True,
    )
    user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        unique=True,
        nullable=True,
    )
    contact_number: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    department: Mapped["Department"] = relationship(back_populates="gis")
    zi: Mapped[Optional["ZI"]] = relationship(back_populates="gis")
    user: Mapped[Optional["User"]] = relationship(back_populates="gi_profile")
    allocations: Mapped[list["PointAllocation"]] = relationship(back_populates="gi")


class TrafficPoint(Base, TimestampMixin):
    __tablename__ = "traffic_points"
    __table_args__ = (
        UniqueConstraint("department_id", "point_code", name="uq_points_dept_code"),
        CheckConstraint(
            "(latitude IS NULL) OR (latitude BETWEEN -90 AND 90)",
            name="ck_points_latitude",
        ),
        CheckConstraint(
            "(longitude IS NULL) OR (longitude BETWEEN -180 AND 180)",
            name="ck_points_longitude",
        ),
        Index("ix_points_department_active", "department_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    point_code: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    point_name: Mapped[str] = mapped_column(String(120), nullable=False)
    address: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    # Coordinates remain NULL until configured by an authorized user (no invented coordinates).
    latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    department: Mapped["Department"] = relationship(back_populates="points")
    allocations: Mapped[list["PointAllocation"]] = relationship(back_populates="point")


class PointAllocation(Base, TimestampMixin):
    """Maps each Traffic Point to its active ZI and GI (history preserved)."""

    __tablename__ = "point_allocations"
    __table_args__ = (
        Index(
            "uq_point_allocations_active_point",
            "point_id",
            unique=True,
            sqlite_where=text("is_active = 1"),
            postgresql_where=text("is_active = true"),
        ),
        Index("ix_point_allocations_zi_active", "zi_id", "is_active"),
        Index("ix_point_allocations_gi_active", "gi_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    point_id: Mapped[int] = mapped_column(
        ForeignKey("traffic_points.id", ondelete="RESTRICT"),
        nullable=False,
    )
    zi_id: Mapped[int] = mapped_column(
        ForeignKey("zis.id", ondelete="RESTRICT"),
        nullable=False,
    )
    gi_id: Mapped[int] = mapped_column(
        ForeignKey("gis.id", ondelete="RESTRICT"),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
    unassigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    assigned_by_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    point: Mapped["TrafficPoint"] = relationship(back_populates="allocations")
    zi: Mapped["ZI"] = relationship(back_populates="allocations")
    gi: Mapped["GI"] = relationship(back_populates="allocations")
