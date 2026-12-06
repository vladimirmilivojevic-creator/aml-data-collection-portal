"""Supervisor analytics, exports and the demo reset."""

import csv
import io

from app.reports import safe_cell
from tests.conftest import OPEN_PERIOD, PREVIOUS_PERIOD, login, open_return, period_id


def overview(client, headers, label=OPEN_PERIOD):
    response = client.get(f"/api/analytics/periods/{period_id(client, headers, label)}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_period_overview_counts_and_ranks(client, supervisor):
    data = overview(client, supervisor)
    assert data["previous_period"]["label"] == PREVIOUS_PERIOD
    assert data["status_counts"] == {"not_started": 1, "draft": 2, "submitted": 2, "returned": 1, "accepted": 2}

    scored = [row for row in data["institutions"] if row["residual_risk"] is not None]
    assert {row["status"] for row in scored} == {"submitted", "accepted"}
    assert [row["residual_risk"] for row in scored] == sorted((r["residual_risk"] for r in scored), reverse=True)
    for row in scored:
        assert row["change"] == round(row["residual_risk"] - row["previous_residual"], 2)

    unscored = {row["institution"]["code"]: row for row in data["institutions"] if row["residual_risk"] is None}
    assert unscored["MFB"]["status"] == "not_started" and unscored["MFB"]["submission_id"] is None
    assert unscored["MFB"]["previous_residual"] is not None
    assert data["average_residual"] == round(sum(r["residual_risk"] for r in scored) / len(scored), 2)


def test_first_period_has_nothing_to_compare_with(client, supervisor):
    data = overview(client, supervisor, "2024-H2")
    assert data["previous_period"] is None
    assert data["status_counts"]["accepted"] == 8
    assert all(row["change"] is None for row in data["institutions"])
    assert data["previous_average_residual"] is None


def test_unknown_ids_answer_404(client, supervisor):
    assert client.get("/api/analytics/periods/999", headers=supervisor).status_code == 404
    assert client.get("/api/analytics/institutions/999/trend", headers=supervisor).status_code == 404


def test_institution_trend_uses_the_previous_period(client, supervisor):
    row = next(r for r in overview(client, supervisor)["institutions"] if r["institution"]["code"] == "VDB")
    trend = client.get(f"/api/analytics/institutions/{row['institution']['id']}/trend", headers=supervisor).json()
    labels = [p["period_label"] for p in trend["points"]]
    assert labels == ["2024-H2", "2025-H1", "2025-H2", "2026-H1"]
    assert trend["points"][0]["change"] is None
    for before, after in zip(trend["points"], trend["points"][1:], strict=False):
        assert after["change"] == round(after["residual_risk"] - before["residual_risk"], 2)


def test_scores_csv(client, supervisor):
    open_id = period_id(client, supervisor, OPEN_PERIOD)
    response = client.get(f"/api/exports/periods/{open_id}/scores.csv", headers=supervisor)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert 'filename="risk-scores-2026-H1.csv"' in response.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert len(rows) == 8
    assert {"institution", "residual_risk", "change"} <= set(rows[0])


def test_answers_csv_flattens_tables(client, supervisor):
    open_id = period_id(client, supervisor, OPEN_PERIOD)
    response = client.get(f"/api/exports/periods/{open_id}/answers.csv", headers=supervisor)
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert len(rows) == 7  # Marchfeld has not started
    assert "customers_by_type.natural_persons.customers" in rows[0]
    tyrol = next(r for r in rows if r["institution_code"] == "TPB")
    assert int(tyrol["customers_total"]) > 0


def test_pdf_report(client, supervisor):
    open_id = period_id(client, supervisor, OPEN_PERIOD)
    response = client.get(f"/api/exports/periods/{open_id}/report.pdf", headers=supervisor)
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")
    assert len(response.content) > 1500


def test_exports_are_for_supervisors_only(client, danube):
    assert client.get("/api/exports/periods/1/scores.csv", headers=danube).status_code == 403


def test_csv_cells_cannot_become_formulas():
    assert safe_cell('=HYPERLINK("http://evil")') == '\'=HYPERLINK("http://evil")'
    assert safe_cell("@SUM(A1)") == "'@SUM(A1)"
    assert safe_cell("Danube Commercial Bank") == "Danube Commercial Bank"
    assert safe_cell(-1.5) == -1.5  # numbers stay numbers


def test_demo_reset_restores_the_starting_state(client, supervisor, marchfeld):
    open_return(client, marchfeld)  # changes the data
    assert overview(client, supervisor)["status_counts"]["not_started"] == 0

    assert client.post("/api/demo/reset", headers=supervisor).status_code == 204
    fresh = login(client, "supervisor@authority.demo")
    assert overview(client, fresh)["status_counts"]["not_started"] == 1


def test_demo_reset_is_disabled_outside_demo_mode(client, supervisor, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "demo_mode", False)
    assert client.post("/api/demo/reset", headers=supervisor).status_code == 404
