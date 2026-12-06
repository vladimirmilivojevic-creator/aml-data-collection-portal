from fastapi import APIRouter, HTTPException, status

from app import services
from app.deps import DB, Supervisor
from app.models import Institution, ReportingPeriod
from app.schemas import InstitutionTrend, PeriodOverview

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


async def get_period(db, period_id: int) -> ReportingPeriod:
    period = await db.get(ReportingPeriod, period_id)
    if period is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reporting period not found")
    return period


@router.get("/periods/{period_id}", response_model=PeriodOverview)
async def period_overview(period_id: int, db: DB, user: Supervisor) -> PeriodOverview:
    """Status of every institution, its risk scores and the change against the previous period."""
    return await services.period_overview(db, await get_period(db, period_id))


@router.get("/institutions/{institution_id}/trend", response_model=InstitutionTrend)
async def institution_trend(institution_id: int, db: DB, user: Supervisor) -> InstitutionTrend:
    institution = await db.get(Institution, institution_id)
    if institution is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Institution not found")
    return await services.institution_trend(db, institution)
