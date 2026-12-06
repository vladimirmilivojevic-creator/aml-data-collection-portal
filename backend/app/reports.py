"""CSV and PDF exports for supervisors."""

import csv
import io
from typing import Any

from fpdf import FPDF

from app import domain
from app.db import utcnow
from app.models import Submission
from app.schemas import PeriodOverview

SCORE_COLUMNS = [
    "institution_code",
    "institution",
    "status",
    "inherent_risk",
    "controls_score",
    "residual_risk",
    "risk_band",
    "previous_residual",
    "change",
]


def safe_cell(value: Any) -> Any:
    """Stop CSV formula injection: Excel runs cells that start with = + - @ as formulas (OWASP)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def _csv(header: list[str], rows: list[list[Any]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(header)
    writer.writerows([[safe_cell(value) for value in row] for row in rows])
    return buffer.getvalue()


def scores_csv(overview: PeriodOverview) -> str:
    rows = [
        [
            row.institution.code,
            row.institution.name,
            row.status,
            row.inherent_risk,
            row.controls_score,
            row.residual_risk,
            row.risk_band,
            row.previous_residual,
            row.change,
        ]
        for row in overview.institutions
    ]
    return _csv(SCORE_COLUMNS, rows)


def answers_csv(definition: dict[str, Any], submissions: list[Submission]) -> str:
    """One row per institution, one column per answer; table cells become ``table.row.column`` columns."""
    columns: list[str] = []
    for question in domain.questions(definition):
        if question["type"] == "table":
            columns += [
                f"{question['key']}.{r['key']}.{c['key']}" for r in question["rows"] for c in question["columns"]
            ]
        else:
            columns.append(question["key"])

    def value(answers: dict[str, Any], column: str) -> Any:
        if "." in column:
            table, row, col = column.split(".")
            return domain.table_cell(answers.get(table), row, col)
        return answers.get(column)

    rows = [
        [s.institution.code, s.institution.name, s.status] + [value(s.answers, column) for column in columns]
        for s in submissions
    ]
    return _csv(["institution_code", "institution", "status", *columns], rows)


def _latin1(text: Any) -> str:
    """The built-in PDF fonts cover Latin-1 only."""
    return ("" if text is None else str(text)).encode("latin-1", "replace").decode("latin-1")


def overview_pdf(overview: PeriodOverview, survey_title: str) -> bytes:
    """A one-page period report: status summary and the institutions ranked by residual risk."""
    pdf = FPDF(orientation="landscape", format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 9, _latin1(f"{survey_title} - period {overview.period.label}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(90, 90, 90)
    previous = overview.previous_period.label if overview.previous_period else "none"
    pdf.cell(
        0,
        6,
        _latin1(
            f"Reference period {overview.period.starts_on} to {overview.period.ends_on} | "
            f"deadline {overview.period.deadline} | compared with {previous} | "
            f"generated {utcnow():%Y-%m-%d %H:%M} UTC"
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    counts = ", ".join(f"{status.replace('_', ' ')}: {n}" for status, n in overview.status_counts.items())
    pdf.cell(0, 6, _latin1(f"Status: {counts}"), new_x="LMARGIN", new_y="NEXT")
    pdf.cell(
        0,
        6,
        _latin1(
            f"Average residual risk: {overview.average_residual or '-'} "
            f"(previous period: {overview.previous_average_residual or '-'})"
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(4)

    headers = ["Institution", "Status", "Inherent", "Controls", "Residual", "Band", "Previous", "Change", ""]
    widths = [70, 28, 22, 22, 22, 30, 22, 20, 40]
    pdf.set_text_color(0, 0, 0)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_fill_color(230, 236, 245)
    for header, width in zip(headers, widths, strict=True):
        pdf.cell(width, 8, header, border=1, fill=True)
    pdf.ln()

    pdf.set_font("Helvetica", "", 10)
    for row in overview.institutions:
        values = [
            row.institution.name,
            row.status.replace("_", " "),
            row.inherent_risk,
            row.controls_score,
            row.residual_risk,
            row.risk_band,
            row.previous_residual,
            f"{row.change:+.2f}" if row.change is not None else None,
        ]
        for value, width in zip(values, widths, strict=False):
            pdf.cell(width, 7, _latin1("-" if value is None else value), border=1)
        # Small bar: residual risk on the 1-4 scale.
        x, y = pdf.get_x(), pdf.get_y()
        pdf.cell(widths[-1], 7, "", border=1)
        if row.residual_risk:
            pdf.set_fill_color(*_band_colour(row.residual_risk))
            pdf.rect(x + 2, y + 2, (widths[-1] - 4) * row.residual_risk / 4, 3, style="F")
        pdf.ln()

    pdf.ln(4)
    pdf.set_font("Helvetica", "I", 9)
    pdf.set_text_color(90, 90, 90)
    pdf.multi_cell(
        0,
        5,
        "Scores run from 1 (low risk) to 4 (high risk). Residual risk is the average of inherent risk and the "
        "controls score. Only submitted and accepted returns are scored; change is compared with the accepted "
        "return of the previous period.",
    )
    return bytes(pdf.output())


def _band_colour(residual: float) -> tuple[int, int, int]:
    if residual <= 1.75:
        return (46, 160, 67)
    if residual <= 2.5:
        return (240, 180, 41)
    if residual <= 3.25:
        return (230, 120, 30)
    return (200, 40, 40)
