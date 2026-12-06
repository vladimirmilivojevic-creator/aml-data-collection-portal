from fastapi import APIRouter, Response
from sqlalchemy import select

from app import reports, services
from app.deps import DB, Supervisor
from app.models import Submission
from app.routers.analytics import get_period

router = APIRouter(prefix="/api/exports", tags=["exports"])


def _download(content: str | bytes, media_type: str, filename: str) -> Response:
    return Response(
        content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )


@router.get("/periods/{period_id}/scores.csv")
async def scores_csv(period_id: int, db: DB, user: Supervisor) -> Response:
    period = await get_period(db, period_id)
    overview = await services.period_overview(db, period)
    return _download(reports.scores_csv(overview), "text/csv", f"risk-scores-{period.label}.csv")


@router.get("/periods/{period_id}/answers.csv")
async def answers_csv(period_id: int, db: DB, user: Supervisor) -> Response:
    period = await get_period(db, period_id)
    submissions = list(
        await db.scalars(select(Submission).where(Submission.period_id == period.id).order_by(Submission.id))
    )
    content = reports.answers_csv(period.survey.definition, submissions)
    return _download(content, "text/csv", f"answers-{period.label}.csv")


@router.get("/periods/{period_id}/report.pdf")
async def report_pdf(period_id: int, db: DB, user: Supervisor) -> Response:
    period = await get_period(db, period_id)
    overview = await services.period_overview(db, period)
    pdf = reports.overview_pdf(overview, period.survey.title)
    return _download(pdf, "application/pdf", f"aml-risk-report-{period.label}.pdf")
