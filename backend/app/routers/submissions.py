from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select

from app import services
from app.deps import DB, CurrentUser, FormFiller, Supervisor, VisibleSubmission
from app.models import ReportingPeriod, Submission, SubmissionEvent
from app.schemas import AnswersIn, EventOut, ReviewIn, SubmissionOut, SubmissionSummary

router = APIRouter(prefix="/api", tags=["submissions"])


@router.get("/submissions", response_model=list[SubmissionSummary])
async def list_submissions(
    db: DB,
    user: Supervisor,
    period_id: int | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[Submission]:
    query = select(Submission).order_by(Submission.updated_at.desc(), Submission.id.desc())
    if period_id is not None:
        query = query.where(Submission.period_id == period_id)
    if status_filter:
        query = query.where(Submission.status == status_filter)
    return list(await db.scalars(query.limit(limit).offset(offset)))


@router.post("/periods/{period_id}/submission", response_model=SubmissionOut)
async def start_submission(period_id: int, db: DB, user: FormFiller) -> SubmissionOut:
    """Open the institution's return for a period (an empty draft is created on first access)."""
    period = await db.get(ReportingPeriod, period_id)
    if period is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reporting period not found")
    submission = await services.start_submission(db, period, user)
    return await services.submission_details(db, submission, user)


@router.get("/submissions/{submission_id}", response_model=SubmissionOut)
async def get_submission(submission: VisibleSubmission, user: CurrentUser, db: DB) -> SubmissionOut:
    return await services.submission_details(db, submission, user)


@router.put("/submissions/{submission_id}/answers", response_model=SubmissionOut)
async def save_answers(body: AnswersIn, submission: VisibleSubmission, user: FormFiller, db: DB) -> SubmissionOut:
    """Save a draft. Incomplete answers are fine here; the response lists the current issues."""
    await services.save_draft(db, submission, body.answers, body.version)
    return await services.submission_details(db, submission, user)


@router.post("/submissions/{submission_id}/submit", response_model=SubmissionOut)
async def submit(submission: VisibleSubmission, user: FormFiller, db: DB) -> SubmissionOut:
    """Final validation and scoring. Answers 422 with the list of issues if the return is not complete."""
    await services.submit(db, submission, user)
    return await services.submission_details(db, submission, user)


@router.post("/submissions/{submission_id}/review", response_model=SubmissionOut)
async def review(body: ReviewIn, submission: VisibleSubmission, user: Supervisor, db: DB) -> SubmissionOut:
    await services.review(db, submission, user, body.decision, body.comment)
    return await services.submission_details(db, submission, user)


@router.get("/submissions/{submission_id}/history", response_model=list[EventOut])
async def history(submission: VisibleSubmission, db: DB) -> list[SubmissionEvent]:
    query = (
        select(SubmissionEvent)
        .where(SubmissionEvent.submission_id == submission.id)
        .order_by(SubmissionEvent.created_at, SubmissionEvent.id)
    )
    return list(await db.scalars(query))
