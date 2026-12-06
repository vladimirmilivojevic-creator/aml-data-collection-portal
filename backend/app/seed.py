"""Deterministic demo data: one supervisor, eight fictional banks and four semi-annual reporting periods.

Answers are generated from a small risk profile per bank (same numbers on every run), then go through
the real workflow (submit, accept / return), so the demo data is scored by the same code as live data.
"""

import json
import random
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import services
from app.db import Base
from app.models import Institution, ReportingPeriod, Role, Status, Submission, Survey, User
from app.security import hash_password

DEMO_PASSWORD = "demo1234"
SCHEMA_FILE = Path(__file__).with_name("survey_schema.json")
SECTOR = "Banks (deposit takers)"
SUPERVISOR = ("supervisor@authority.demo", "Anna Berger")


@dataclass(frozen=True)
class Bank:
    code: str
    name: str
    officer: str  # the bank's MLRO (money laundering reporting officer)
    risk: float  # 0 = plain retail bank ... 1 = private / cross-border bank
    weakness: float  # 0 = strong AML controls ... 1 = weak controls
    risk_trend: float = 0.0  # change of ``risk`` per period
    weakness_trend: float = 0.0
    crypto_eur_m: float = 0.0
    digital: bool = False


BANKS = [
    Bank("DCB", "Danube Commercial Bank", "Lukas Gruber", 0.45, 0.30, risk_trend=0.04),
    Bank("ALP", "Alpenland Savings Bank", "Sophie Mayr", 0.15, 0.20),
    Bank("TPB", "Tyrol Private Bank", "Thomas Egger", 0.88, 0.35, weakness_trend=0.09),
    Bank(
        "VDB",
        "Vienna Digital Bank",
        "Lena Wolf",
        0.55,
        0.45,
        risk_trend=0.08,
        weakness_trend=0.06,
        crypto_eur_m=12,
        digital=True,
    ),
    Bank("LCB", "Lakeside Cooperative Bank", "Martin Hofer", 0.10, 0.85, weakness_trend=-0.12),
    Bank("INB", "Inntal Investment Bank", "Julia Brandner", 0.55, 0.25),
    Bank("SPB", "Salzach Payments Bank", "David Lechner", 0.80, 0.60, risk_trend=-0.06, crypto_eur_m=4),
    Bank("MFB", "Marchfeld Farmers Bank", "Eva Steiner", 0.05, 0.40),
]

# label, reference period start / end, deadline. The survey for a half-year opens after it ends.
PERIODS = [
    ("2024-H2", date(2024, 7, 1), date(2024, 12, 31), date(2025, 6, 30)),
    ("2025-H1", date(2025, 1, 1), date(2025, 6, 30), date(2025, 12, 31)),
    ("2025-H2", date(2025, 7, 1), date(2025, 12, 31), date(2026, 6, 30)),
    ("2026-H1", date(2026, 1, 1), date(2026, 6, 30), date(2026, 12, 31)),  # open
]

# What happened in the open period so far, per bank.
OPEN_PERIOD_STATE = {
    "DCB": "draft_with_errors",
    "ALP": "returned",
    "TPB": "submitted",
    "VDB": "submitted",
    "LCB": "accepted",
    "INB": "accepted",
    "SPB": "draft_partial",
    "MFB": "not_started",
}
RETURN_COMMENT = (
    "Your PEP count fell by more than half compared with 2025-H2. "
    "Please check the figure, or explain the change in the comments field and submit again."
)


def officer_email(bank: Bank) -> str:
    return f"mlro@{bank.code.lower()}.demo"


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def generate_answers(bank: Bank, period_index: int) -> dict[str, Any]:
    """Plausible, internally consistent answers (all validation rules pass) for one bank and period."""
    rng = random.Random(f"{bank.code}-{period_index}")
    risk = _clamp(bank.risk + bank.risk_trend * period_index + rng.uniform(-0.03, 0.03))
    weak = _clamp(bank.weakness + bank.weakness_trend * period_index + rng.uniform(-0.03, 0.03))

    size = random.Random(bank.code).randint(18_000, 140_000)
    total = int(size * (1 + 0.025 * period_index))
    high = round(total * (1 + risk * 11) / 100)
    medium = round(total * (14 + risk * 18) / 100)
    low = total - high - medium

    trusts = round(total * risk * 0.02)
    legal = round(total * (0.06 + risk * 0.12))
    natural = total - trusts - legal
    high_trusts = min(trusts, round(high * 0.15))
    high_legal = min(legal, round(high * 0.35))
    high_natural = high - high_trusts - high_legal

    cross_border = round(5 + risk * 55 + rng.uniform(-2, 2), 1)
    crypto = round(bank.crypto_eur_m * (1 + 0.35 * period_index), 1) if bank.crypto_eur_m else None
    answers: dict[str, Any] = {
        "customers_total": total,
        "customers_low_risk": low,
        "customers_medium_risk": medium,
        "customers_high_risk": high,
        "pep_customers": round(total * (0.05 + risk * 1.3) / 100),
        "non_resident_customers": round(total * (2 + risk * 35) / 100),
        "customers_by_type": {
            "natural_persons": {"customers": natural, "high_risk": high_natural},
            "legal_entities": {"customers": legal, "high_risk": high_legal},
            "trusts": {"customers": trusts, "high_risk": high_trusts},
        },
        "cross_border_volume_pct": cross_border,
        "high_risk_country_volume_pct": min(cross_border, round(0.3 + risk * 7 + rng.uniform(-0.3, 0.3), 1)),
        "cash_volume_eur_m": round(total * (0.002 + 0.0045 * (1 - risk)), 1),
        "non_face_to_face_pct": round(min(95.0, 4 + risk * 40 + (45 if bank.digital else 0)), 1),
        "offers_crypto_services": crypto is not None,
        "monitoring_system": "automated" if weak < 0.35 else "partly_automated" if weak < 0.65 else "manual",
        "alert_backlog_days": round(4 + weak * 75 + rng.uniform(-3, 3)),
        "overdue_edd_pct": round(max(0.0, weak * 22 + rng.uniform(-1, 1)), 1),
        "str_filed": round(total * (0.0008 + risk * 0.003) * (1 - weak * 0.5)),
        "training_completion_pct": round(min(100.0, 100 - weak * 35 + rng.uniform(-2, 2)), 1),
        "last_audit": "within_12m" if weak < 0.4 else "within_24m" if weak < 0.7 else "older",
    }
    if crypto is not None:
        answers["crypto_volume_eur_m"] = crypto
    return answers


def _at(day: date, hour: int) -> datetime:
    return datetime(day.year, day.month, day.day, hour, tzinfo=UTC)


async def seed_demo(db: AsyncSession) -> None:
    """Create the demo data once; does nothing if the database already has institutions."""
    if await db.scalar(select(Institution.id).limit(1)):
        return

    definition = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    survey = Survey(
        code=definition["code"], version=definition["version"], title=definition["title"]["en"], definition=definition
    )
    db.add(survey)
    await db.flush()

    password_hash = hash_password(DEMO_PASSWORD)  # one hash for every demo account keeps seeding fast
    supervisor = User(email=SUPERVISOR[0], full_name=SUPERVISOR[1], password_hash=password_hash, role=Role.SUPERVISOR)
    db.add(supervisor)

    institutions: dict[str, Institution] = {}
    officers: dict[str, User] = {}
    for bank in BANKS:
        institution = Institution(code=bank.code, name=bank.name, sector=SECTOR)
        db.add(institution)
        await db.flush()
        institutions[bank.code] = institution
        officers[bank.code] = User(
            email=officer_email(bank),
            full_name=bank.officer,
            password_hash=password_hash,
            role=Role.FORM_FILLER,
            institution_id=institution.id,
        )
        db.add(officers[bank.code])

    # Periods start open so the history can go through the normal workflow; past ones are closed afterwards.
    periods = []
    for label, starts_on, ends_on, deadline in PERIODS:
        period = ReportingPeriod(
            survey_id=survey.id, label=label, starts_on=starts_on, ends_on=ends_on, deadline=deadline, is_open=True
        )
        db.add(period)
        periods.append(period)
    await db.commit()

    for index, period in enumerate(periods):
        is_current = index == len(periods) - 1
        for offset, bank in enumerate(BANKS):
            state = OPEN_PERIOD_STATE[bank.code] if is_current else "accepted"
            if state == "not_started":
                continue
            await _seed_submission(
                db,
                period,
                index,
                bank,
                institutions[bank.code],
                officers[bank.code],
                supervisor,
                state,
                offset,
                is_current,
            )

    for period in periods[:-1]:
        period.is_open = False
    await db.commit()


async def _seed_submission(
    db: AsyncSession,
    period: ReportingPeriod,
    index: int,
    bank: Bank,
    institution: Institution,
    officer: User,
    supervisor: User,
    state: str,
    offset: int,
    is_current: bool,
) -> None:
    answers = generate_answers(bank, index)
    if state == "returned":
        answers["pep_customers"] = round(answers["pep_customers"] * 0.4)  # the drop the supervisor asks about
    if state == "draft_with_errors":
        answers["customers_medium_risk"] += 250  # risk split no longer adds up to the total
        del answers["training_completion_pct"]
    if state == "draft_partial":
        answers = {key: answers[key] for key in ("customers_total", "customers_low_risk", "customers_medium_risk")}

    submission = Submission(period_id=period.id, institution_id=institution.id, status=Status.DRAFT, answers=answers)
    db.add(submission)
    await db.commit()
    submission = await db.get_one(Submission, submission.id)
    if state.startswith("draft"):
        return

    # Closed periods were submitted before their deadline; the open one in the last few weeks.
    submitted_on = date(2026, 11, 20 + offset) if is_current else period.deadline - timedelta(days=20 - offset)
    await services.submit(db, submission, officer, at=_at(submitted_on, 9 + offset))
    if state in ("accepted", "returned"):
        decision = "accept" if state == "accepted" else "return"
        comment = RETURN_COMMENT if state == "returned" else None
        await services.review(
            db, submission, supervisor, decision, comment, at=_at(submitted_on + timedelta(days=3), 14)
        )


async def reset_demo(db: AsyncSession) -> None:
    """Delete everything and seed again (demo mode only)."""
    for table in reversed(Base.metadata.sorted_tables):
        await db.execute(delete(table))
    await db.commit()
    db.expunge_all()  # forget the deleted objects, so new rows can reuse their ids
    await seed_demo(db)
