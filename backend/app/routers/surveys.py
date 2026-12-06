from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.deps import DB, CurrentUser, FormFiller
from app.models import ReportingPeriod, Submission, Survey
from app.schemas import MyReturn, PeriodOut, SubmissionSummary, SurveyOut
from app.services import hide_scores

router = APIRouter(prefix="/api", tags=["surveys"])


@router.get("/periods", response_model=list[PeriodOut])
async def list_periods(db: DB, user: CurrentUser) -> list[ReportingPeriod]:
    return list(await db.scalars(select(ReportingPeriod).order_by(ReportingPeriod.starts_on.desc())))


@router.get("/surveys/{survey_id}", response_model=SurveyOut)
async def get_survey(survey_id: int, db: DB, user: CurrentUser) -> Survey:
    """The questionnaire definition: sections, questions, validation rules and risk indicators."""
    survey = await db.get(Survey, survey_id)
    if survey is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Survey not found")
    return survey


@router.get("/my/returns", response_model=list[MyReturn])
async def my_returns(db: DB, user: FormFiller) -> list[MyReturn]:
    """The form filler's home page: every reporting period with their institution's submission, if any."""
    periods = await db.scalars(select(ReportingPeriod).order_by(ReportingPeriod.starts_on.desc()))
    submissions = {
        s.period_id: s
        for s in await db.scalars(select(Submission).where(Submission.institution_id == user.institution_id))
    }
    return [
        MyReturn(
            period=PeriodOut.model_validate(period),
            submission=hide_scores(SubmissionSummary.model_validate(submissions[period.id]))
            if period.id in submissions
            else None,
        )
        for period in periods
    ]
