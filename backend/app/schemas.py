"""Request and response bodies (Pydantic v2). These shapes are mirrored in frontend/src/app/core/models.ts."""

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class InstitutionOut(ORMModel):
    id: int
    code: str
    name: str
    sector: str


class UserOut(ORMModel):
    id: int
    email: str
    full_name: str
    role: str
    institution: InstitutionOut | None


class PeriodOut(ORMModel):
    id: int
    survey_id: int
    label: str
    starts_on: date
    ends_on: date
    deadline: date
    is_open: bool


class SurveyOut(ORMModel):
    id: int
    code: str
    version: int
    title: str
    definition: dict[str, Any]


class Issue(BaseModel):
    question: str | None
    rule: str | None
    code: str
    message: dict[str, str]


class IndicatorScore(BaseModel):
    key: str
    group: Literal["inherent", "controls"]
    value: Any
    score: int
    weight: float


class SubmissionSummary(ORMModel):
    id: int
    period_id: int
    period_label: str
    institution: InstitutionOut
    status: str
    inherent_risk: float | None
    controls_score: float | None
    residual_risk: float | None
    risk_band: str | None
    submitted_at: datetime | None
    updated_at: datetime
    version: int


class PreviousPeriod(BaseModel):
    """The same institution's accepted submission from the period before, for comparison."""

    period_label: str
    answers: dict[str, Any]
    residual_risk: float | None
    indicator_scores: list[IndicatorScore] | None


class SubmissionOut(SubmissionSummary):
    answers: dict[str, Any]
    indicator_scores: list[IndicatorScore] | None
    review_comment: str | None
    reviewed_at: datetime | None
    issues: list[Issue] = []
    previous: PreviousPeriod | None = None


class MyReturn(BaseModel):
    """A row on the form filler's home page: one period, with or without a submission yet."""

    period: PeriodOut
    submission: SubmissionSummary | None


class AnswersIn(BaseModel):
    answers: dict[str, Any]
    version: int  # the version the user loaded; a different current version means someone else saved first


class ReviewIn(BaseModel):
    decision: Literal["accept", "return"]
    comment: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def comment_required_for_return(self) -> "ReviewIn":
        if self.decision == "return" and not (self.comment or "").strip():
            raise ValueError("Explain what the institution has to correct")
        return self


class EventOut(ORMModel):
    id: int
    action: str
    comment: str | None
    created_at: datetime
    user_name: str


class InstitutionRow(BaseModel):
    institution: InstitutionOut
    submission_id: int | None
    status: str  # draft / submitted / returned / accepted / not_started
    inherent_risk: float | None
    controls_score: float | None
    residual_risk: float | None
    risk_band: str | None
    previous_residual: float | None
    change: float | None  # residual risk now minus previous period


class PeriodOverview(BaseModel):
    period: PeriodOut
    previous_period: PeriodOut | None
    status_counts: dict[str, int]
    average_residual: float | None
    previous_average_residual: float | None
    institutions: list[InstitutionRow]


class TrendPoint(BaseModel):
    period_label: str
    inherent_risk: float
    controls_score: float
    residual_risk: float
    risk_band: str
    change: float | None  # residual risk minus the period before


class InstitutionTrend(BaseModel):
    institution: InstitutionOut
    points: list[TrendPoint]
