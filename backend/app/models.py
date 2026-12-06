"""Database tables (SQLAlchemy 2.0 typed models)."""

from datetime import date, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import Date, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, JSONType, UTCDateTime, utcnow


class Role(StrEnum):
    SUPERVISOR = "supervisor"  # staff of the supervisory authority
    FORM_FILLER = "form_filler"  # compliance officer of a supervised institution


class Status(StrEnum):
    DRAFT = "draft"
    SUBMITTED = "submitted"
    RETURNED = "returned"  # sent back by the supervisor for correction
    ACCEPTED = "accepted"


class Institution(Base):
    """A supervised (obliged) entity, e.g. a bank."""

    __tablename__ = "institutions"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    sector: Mapped[str] = mapped_column(String(100))


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    full_name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20))
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("institutions.id"))
    is_active: Mapped[bool] = mapped_column(default=True)

    institution: Mapped[Institution | None] = relationship(lazy="joined")


class Survey(Base):
    """A questionnaire definition. The form, validation rules and risk indicators live in ``definition`` (JSON)."""

    __tablename__ = "surveys"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(50))
    version: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    definition: Mapped[dict[str, Any]] = mapped_column(JSONType)

    __table_args__ = (UniqueConstraint("code", "version"),)


class ReportingPeriod(Base):
    """One reporting cycle of a survey, e.g. the second half of 2026."""

    __tablename__ = "reporting_periods"

    id: Mapped[int] = mapped_column(primary_key=True)
    survey_id: Mapped[int] = mapped_column(ForeignKey("surveys.id"))
    label: Mapped[str] = mapped_column(String(20), unique=True)
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)
    deadline: Mapped[date] = mapped_column(Date)
    is_open: Mapped[bool] = mapped_column(default=False)

    survey: Mapped[Survey] = relationship(lazy="joined")


class Submission(Base):
    """An institution's answers for one period. Scores are a snapshot taken at submit time."""

    __tablename__ = "submissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    period_id: Mapped[int] = mapped_column(ForeignKey("reporting_periods.id"))
    institution_id: Mapped[int] = mapped_column(ForeignKey("institutions.id"))
    status: Mapped[str] = mapped_column(String(20), default=Status.DRAFT)
    answers: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)

    inherent_risk: Mapped[float | None] = mapped_column(Float)
    controls_score: Mapped[float | None] = mapped_column(Float)
    residual_risk: Mapped[float | None] = mapped_column(Float)
    risk_band: Mapped[str | None] = mapped_column(String(20))
    indicator_scores: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONType)

    submitted_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    review_comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    # Optimistic locking: every UPDATE checks and increments it, so a concurrent change fails instead of
    # silently overwriting (e.g. two colleagues saving the same draft, two supervisors reviewing at once).
    version: Mapped[int] = mapped_column(nullable=False)

    period: Mapped[ReportingPeriod] = relationship(lazy="joined")
    institution: Mapped[Institution] = relationship(lazy="joined")

    __table_args__ = (UniqueConstraint("period_id", "institution_id"),)
    __mapper_args__ = {"version_id_col": version}

    @property
    def period_label(self) -> str:
        return self.period.label


class SubmissionEvent(Base):
    """Workflow history: who saved, submitted, accepted or returned a submission, and when."""

    __tablename__ = "submission_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    submission_id: Mapped[int] = mapped_column(ForeignKey("submissions.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(20))
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    user: Mapped[User] = relationship(lazy="joined")

    @property
    def user_name(self) -> str:
        return self.user.full_name
