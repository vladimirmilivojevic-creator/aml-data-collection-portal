"""Submission workflow and supervisor analytics, shared by the API routes, the exports and the demo seed."""

from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import domain
from app.db import utcnow
from app.models import Institution, ReportingPeriod, Role, Status, Submission, SubmissionEvent, User
from app.schemas import (
    InstitutionOut,
    InstitutionRow,
    InstitutionTrend,
    Issue,
    PeriodOut,
    PeriodOverview,
    PreviousPeriod,
    SubmissionOut,
    SubmissionSummary,
    TrendPoint,
)

# The whole workflow in one table: current status -> action -> new status.
TRANSITIONS: dict[str, dict[str, Status]] = {
    Status.DRAFT: {"submit": Status.SUBMITTED},
    Status.RETURNED: {"submit": Status.SUBMITTED},
    Status.SUBMITTED: {"accept": Status.ACCEPTED, "return": Status.RETURNED},
    Status.ACCEPTED: {},
}
SCORED_STATUSES = (Status.SUBMITTED, Status.ACCEPTED)


class WorkflowError(Exception):
    """A request that is valid but not allowed in the current state (answered with 409 Conflict)."""


class SubmissionInvalid(Exception):
    """Submit was refused because the answers break validation rules (answered with 422)."""

    def __init__(self, issues: list[dict[str, Any]]):
        super().__init__("The submission has validation errors")
        self.issues = issues


def is_editable(submission: Submission) -> bool:
    return submission.status in (Status.DRAFT, Status.RETURNED) and submission.period.is_open


def _next_status(submission: Submission, action: str) -> Status:
    target = TRANSITIONS[submission.status].get(action)
    if target is None:
        raise WorkflowError(f"Cannot {action} a submission that is {submission.status}")
    return target


def _log(db: AsyncSession, submission: Submission, user: User, action: str, at: datetime, comment: str | None = None):
    db.add(SubmissionEvent(submission_id=submission.id, user_id=user.id, action=action, comment=comment, created_at=at))


async def start_submission(db: AsyncSession, period: ReportingPeriod, user: User) -> Submission:
    """Return the institution's submission for the period, creating an empty draft on first access."""
    existing = await db.scalar(
        select(Submission).where(Submission.period_id == period.id, Submission.institution_id == user.institution_id)
    )
    if existing:
        return existing
    if not period.is_open:
        raise WorkflowError(f"Reporting period {period.label} is closed")
    submission = Submission(period_id=period.id, institution_id=user.institution_id, status=Status.DRAFT, answers={})
    db.add(submission)
    await db.flush()
    _log(db, submission, user, "started", utcnow())
    await db.commit()
    return await db.get_one(Submission, submission.id)


async def save_draft(db: AsyncSession, submission: Submission, answers: dict[str, Any], version: int) -> None:
    if not is_editable(submission):
        raise WorkflowError(f"A {submission.status} submission cannot be edited")
    if version != submission.version:
        raise WorkflowError("Someone else saved this submission in the meantime. Reload to see their changes.")
    submission.answers = domain.clean_answers(submission.period.survey.definition, answers)
    await db.commit()


async def submit(db: AsyncSession, submission: Submission, user: User, at: datetime | None = None) -> None:
    """Final validation, then score the answers and hand the submission to the supervisor."""
    if not submission.period.is_open:
        raise WorkflowError(f"Reporting period {submission.period.label} is closed")
    new_status = _next_status(submission, "submit")
    definition = submission.period.survey.definition
    issues = domain.validate(definition, submission.answers, final=True)
    if issues:
        raise SubmissionInvalid(issues)

    scores = domain.score_submission(definition, submission.answers)
    at = at or utcnow()
    submission.status = new_status
    submission.inherent_risk = scores["inherent_risk"]
    submission.controls_score = scores["controls_score"]
    submission.residual_risk = scores["residual_risk"]
    submission.risk_band = scores["risk_band"]
    submission.indicator_scores = scores["indicators"]
    submission.submitted_at = at
    submission.review_comment = None
    _log(db, submission, user, "submitted", at)
    await db.commit()


async def review(
    db: AsyncSession, submission: Submission, user: User, decision: str, comment: str | None, at: datetime | None = None
) -> None:
    """Supervisor decision: accept the data, or return it to the institution with a comment."""
    new_status = _next_status(submission, decision)
    at = at or utcnow()
    submission.status = new_status
    submission.reviewed_at = at
    submission.review_comment = comment
    _log(db, submission, user, "accepted" if decision == "accept" else "returned", at, comment)
    await db.commit()


async def previous_period(db: AsyncSession, period: ReportingPeriod) -> ReportingPeriod | None:
    return await db.scalar(
        select(ReportingPeriod)
        .where(ReportingPeriod.survey_id == period.survey_id, ReportingPeriod.ends_on < period.starts_on)
        .order_by(ReportingPeriod.ends_on.desc())
        .limit(1)
    )


def hide_scores[M: (SubmissionSummary, SubmissionOut)](model: M) -> M:
    """Risk scores are supervisory information: an institution never sees its own rating."""
    hidden = {"inherent_risk": None, "controls_score": None, "residual_risk": None, "risk_band": None}
    if isinstance(model, SubmissionOut):
        hidden["indicator_scores"] = None
        if model.previous:
            hidden["previous"] = model.previous.model_copy(update={"residual_risk": None, "indicator_scores": None})
    return model.model_copy(update=hidden)


async def submission_details(db: AsyncSession, submission: Submission, viewer: User) -> SubmissionOut:
    """Submission with live validation issues (while editable) and last period's accepted data for comparison."""
    out = SubmissionOut.model_validate(submission)
    if is_editable(submission):
        issues = domain.validate(submission.period.survey.definition, submission.answers, final=False)
        out.issues = [Issue.model_validate(issue) for issue in issues]

    before = await previous_period(db, submission.period)
    if before:
        earlier = await db.scalar(
            select(Submission).where(
                Submission.period_id == before.id,
                Submission.institution_id == submission.institution_id,
                Submission.status == Status.ACCEPTED,
            )
        )
        if earlier:
            out.previous = PreviousPeriod(
                period_label=before.label,
                answers=earlier.answers,
                residual_risk=earlier.residual_risk,
                indicator_scores=earlier.indicator_scores,
            )
    return out if viewer.role == Role.SUPERVISOR else hide_scores(out)


async def period_overview(db: AsyncSession, period: ReportingPeriod) -> PeriodOverview:
    """One row per institution: status, scores and the change against the previous period."""
    before = await previous_period(db, period)
    institutions = (await db.scalars(select(Institution).order_by(Institution.name))).all()
    current = {
        s.institution_id: s for s in await db.scalars(select(Submission).where(Submission.period_id == period.id))
    }
    earlier = {}
    if before:
        earlier = {
            s.institution_id: s
            for s in await db.scalars(
                select(Submission).where(Submission.period_id == before.id, Submission.status == Status.ACCEPTED)
            )
        }

    rows = []
    for institution in institutions:
        submission = current.get(institution.id)
        scored = submission if submission and submission.status in SCORED_STATUSES else None
        previous_residual = earlier[institution.id].residual_risk if institution.id in earlier else None
        residual = scored.residual_risk if scored else None
        rows.append(
            InstitutionRow(
                institution=InstitutionOut.model_validate(institution),
                submission_id=submission.id if submission else None,
                status=submission.status if submission else "not_started",
                inherent_risk=scored.inherent_risk if scored else None,
                controls_score=scored.controls_score if scored else None,
                residual_risk=residual,
                risk_band=scored.risk_band if scored else None,
                previous_residual=previous_residual,
                change=round(residual - previous_residual, 2)
                if residual is not None and previous_residual is not None
                else None,
            )
        )
    # Riskiest institutions first; rows without a score at the end.
    rows.sort(key=lambda row: -(row.residual_risk or 0))

    status_counts = {status: 0 for status in ["not_started", *Status]}
    for row in rows:
        status_counts[row.status] += 1

    def average(values: list[float | None]) -> float | None:
        present = [v for v in values if v is not None]
        return round(sum(present) / len(present), 2) if present else None

    return PeriodOverview(
        period=PeriodOut.model_validate(period),
        previous_period=PeriodOut.model_validate(before) if before else None,
        status_counts=status_counts,
        average_residual=average([row.residual_risk for row in rows]),
        previous_average_residual=average([row.previous_residual for row in rows]),
        institutions=rows,
    )


async def institution_trend(db: AsyncSession, institution: Institution) -> InstitutionTrend:
    """Scores of one institution over all periods; LAG() gives the change against the period before."""
    previous_residual = func.lag(Submission.residual_risk).over(order_by=ReportingPeriod.starts_on)
    result = await db.execute(
        select(
            ReportingPeriod.label,
            Submission.inherent_risk,
            Submission.controls_score,
            Submission.residual_risk,
            Submission.risk_band,
            previous_residual,
        )
        .join(ReportingPeriod, Submission.period_id == ReportingPeriod.id)
        .where(Submission.institution_id == institution.id, Submission.status.in_(SCORED_STATUSES))
        .order_by(ReportingPeriod.starts_on)
    )
    points = [
        TrendPoint(
            period_label=label,
            inherent_risk=inherent,
            controls_score=controls,
            residual_risk=residual,
            risk_band=band,
            change=round(residual - before, 2) if before is not None else None,
        )
        for label, inherent, controls, residual, band, before in result.all()
    ]
    return InstitutionTrend(institution=InstitutionOut.model_validate(institution), points=points)
