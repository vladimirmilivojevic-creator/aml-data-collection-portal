"""The draft -> submit -> review workflow, tenancy and concurrency."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm.exc import StaleDataError

from app.models import Submission
from app.seed import BANKS, generate_answers
from tests.conftest import OPEN_PERIOD, PREVIOUS_PERIOD, open_return, period_id


def fixed_answers(draft: dict) -> dict:
    """Danube's seeded draft has two problems: the risk split is off by 250 and training is missing."""
    answers = dict(draft["answers"])
    answers["customers_medium_risk"] -= 250
    answers["training_completion_pct"] = 92.5
    return answers


def test_my_returns_lists_every_period(client, danube):
    returns = client.get("/api/my/returns", headers=danube).json()
    assert [r["period"]["label"] for r in returns] == ["2026-H1", "2025-H2", "2025-H1", "2024-H2"]
    assert returns[0]["period"]["is_open"] and returns[0]["submission"]["status"] == "draft"
    assert all(r["submission"]["status"] == "accepted" for r in returns[1:])
    assert all(r["submission"]["residual_risk"] is None for r in returns[1:])  # scores stay with the supervisor


def test_draft_shows_live_issues_and_last_period_for_comparison(client, danube):
    draft = open_return(client, danube)
    assert draft["status"] == "draft"
    assert {i["rule"] for i in draft["issues"]} == {"risk_split"}  # missing answers are not issues in a draft
    assert draft["previous"]["period_label"] == PREVIOUS_PERIOD
    assert draft["previous"]["answers"]["customers_total"] > 0


def test_save_draft_cleans_answers_and_bumps_the_version(client, danube):
    draft = open_return(client, danube)
    answers = fixed_answers(draft) | {"offers_crypto_services": False, "crypto_volume_eur_m": 50, "not_a_question": 1}
    saved = client.put(
        f"/api/submissions/{draft['id']}/answers",
        headers=danube,
        json={"answers": answers, "version": draft["version"]},
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["issues"] == []
    assert "crypto_volume_eur_m" not in body["answers"]  # hidden question
    assert "not_a_question" not in body["answers"]
    assert body["version"] == draft["version"] + 1


def test_saving_an_outdated_version_is_refused(client, danube):
    draft = open_return(client, danube)
    first = client.put(
        f"/api/submissions/{draft['id']}/answers",
        headers=danube,
        json={"answers": fixed_answers(draft), "version": draft["version"]},
    )
    assert first.status_code == 200
    second = client.put(
        f"/api/submissions/{draft['id']}/answers", headers=danube, json={"answers": {}, "version": draft["version"]}
    )
    assert second.status_code == 409
    assert "Reload" in second.json()["detail"]


def test_submit_with_errors_returns_the_issues(client, danube):
    draft = open_return(client, danube)
    response = client.post(f"/api/submissions/{draft['id']}/submit", headers=danube)
    assert response.status_code == 422
    keys = {i["rule"] or f"{i['question']}:{i['code']}" for i in response.json()["issues"]}
    assert keys == {"risk_split", "training_completion_pct:required"}


def test_full_cycle_submit_return_resubmit_accept(client, danube, supervisor):
    draft = open_return(client, danube)
    client.put(
        f"/api/submissions/{draft['id']}/answers",
        headers=danube,
        json={"answers": fixed_answers(draft), "version": draft["version"]},
    )

    submitted = client.post(f"/api/submissions/{draft['id']}/submit", headers=danube).json()
    assert submitted["status"] == "submitted"
    assert submitted["issues"] == []
    # The bank never sees its own rating; the supervisor does.
    assert submitted["residual_risk"] is None and submitted["indicator_scores"] is None
    assert submitted["previous"]["residual_risk"] is None
    scored = client.get(f"/api/submissions/{draft['id']}", headers=supervisor).json()
    assert 1 <= scored["residual_risk"] <= 4 and scored["risk_band"]
    assert len(scored["indicator_scores"]) == 13
    assert scored["previous"]["residual_risk"] is not None

    # Submitted data is frozen for the bank.
    frozen = client.put(
        f"/api/submissions/{draft['id']}/answers", headers=danube, json={"answers": {}, "version": submitted["version"]}
    )
    assert frozen.status_code == 409

    no_comment = client.post(f"/api/submissions/{draft['id']}/review", headers=supervisor, json={"decision": "return"})
    assert no_comment.status_code == 422

    returned = client.post(
        f"/api/submissions/{draft['id']}/review",
        headers=supervisor,
        json={"decision": "return", "comment": "Please explain the cash volume."},
    ).json()
    assert returned["status"] == "returned" and returned["review_comment"] == "Please explain the cash volume."

    resubmitted = client.post(f"/api/submissions/{draft['id']}/submit", headers=danube).json()
    assert resubmitted["status"] == "submitted" and resubmitted["review_comment"] is None

    accepted = client.post(
        f"/api/submissions/{draft['id']}/review", headers=supervisor, json={"decision": "accept"}
    ).json()
    assert accepted["status"] == "accepted"

    again = client.post(f"/api/submissions/{draft['id']}/review", headers=supervisor, json={"decision": "accept"})
    assert again.status_code == 409

    history = client.get(f"/api/submissions/{draft['id']}/history", headers=danube).json()
    assert [e["action"] for e in history] == ["submitted", "returned", "submitted", "accepted"]
    assert history[1]["user_name"] == "Anna Berger" and history[1]["comment"] == "Please explain the cash volume."


def test_returned_submission_can_be_corrected(client, alpenland):
    returned = open_return(client, alpenland)
    assert returned["status"] == "returned"
    assert "PEP" in returned["review_comment"]
    assert returned["previous"]["answers"]["pep_customers"] > returned["answers"]["pep_customers"]

    answers = returned["answers"] | {"comments": "Closed accounts of former PEPs after a review."}
    saved = client.put(
        f"/api/submissions/{returned['id']}/answers",
        headers=alpenland,
        json={"answers": answers, "version": returned["version"]},
    )
    assert saved.status_code == 200
    assert client.post(f"/api/submissions/{returned['id']}/submit", headers=alpenland).json()["status"] == "submitted"


def test_first_access_creates_an_empty_draft(client, marchfeld):
    created = open_return(client, marchfeld)
    assert created["status"] == "draft" and created["answers"] == {}
    assert open_return(client, marchfeld)["id"] == created["id"]  # second call returns the same draft
    history = client.get(f"/api/submissions/{created['id']}/history", headers=marchfeld).json()
    assert [e["action"] for e in history] == ["started"]


def test_closed_period_cannot_be_started_or_edited(client, marchfeld, danube):
    closed = period_id(client, marchfeld, PREVIOUS_PERIOD)
    # Marchfeld has an accepted return for 2025-H2: it is returned read-only.
    assert client.post(f"/api/periods/{closed}/submission", headers=marchfeld).json()["status"] == "accepted"
    assert client.post("/api/periods/999/submission", headers=marchfeld).status_code == 404

    previous = client.post(f"/api/periods/{closed}/submission", headers=danube).json()
    assert previous["issues"] == []
    response = client.post(f"/api/submissions/{previous['id']}/submit", headers=danube)
    assert response.status_code == 409


def test_new_draft_in_a_closed_period_is_refused(client, run_db, marchfeld):
    async def delete_marchfeld_history(db):
        from sqlalchemy import delete

        from app.models import Institution, SubmissionEvent

        institution = await db.scalar(select(Institution).where(Institution.code == "MFB"))
        ids = select(Submission.id).where(Submission.institution_id == institution.id)
        await db.execute(delete(SubmissionEvent).where(SubmissionEvent.submission_id.in_(ids)))
        await db.execute(delete(Submission).where(Submission.institution_id == institution.id))
        await db.commit()

    run_db(delete_marchfeld_history)
    closed = period_id(client, marchfeld, PREVIOUS_PERIOD)
    assert client.post(f"/api/periods/{closed}/submission", headers=marchfeld).status_code == 409


def test_banks_cannot_see_each_other(client, danube, alpenland):
    alpenland_return = open_return(client, alpenland)
    assert client.get(f"/api/submissions/{alpenland_return['id']}", headers=danube).status_code == 404
    assert client.get(f"/api/submissions/{alpenland_return['id']}/history", headers=danube).status_code == 404
    response = client.put(
        f"/api/submissions/{alpenland_return['id']}/answers", headers=danube, json={"answers": {}, "version": 1}
    )
    assert response.status_code == 404


def test_supervisor_cannot_fill_in_and_bank_cannot_review(client, supervisor, danube):
    draft = open_return(client, danube)
    assert client.post(f"/api/submissions/{draft['id']}/submit", headers=supervisor).status_code == 403
    review = client.post(f"/api/submissions/{draft['id']}/review", headers=danube, json={"decision": "accept"})
    assert review.status_code == 403


def test_supervisor_lists_submissions_with_filters_and_paging(client, supervisor):
    open_id = period_id(client, supervisor, OPEN_PERIOD)
    submitted = client.get(f"/api/submissions?period_id={open_id}&status=submitted", headers=supervisor).json()
    assert {s["institution"]["code"] for s in submitted} == {"TPB", "VDB"}

    page1 = client.get("/api/submissions?limit=5&offset=0", headers=supervisor).json()
    page2 = client.get("/api/submissions?limit=5&offset=5", headers=supervisor).json()
    assert len(page1) == len(page2) == 5
    assert not {s["id"] for s in page1} & {s["id"] for s in page2}
    assert client.get("/api/submissions?limit=500", headers=supervisor).status_code == 422


def test_survey_definition_is_served(client, danube):
    period = client.get("/api/periods", headers=danube).json()[0]
    survey = client.get(f"/api/surveys/{period['survey_id']}", headers=danube).json()
    assert survey["code"] == "AML-RISK-RETURN"
    assert {s["key"] for s in survey["definition"]["sections"]} == {"customers", "products", "controls"}
    assert client.get("/api/surveys/999", headers=danube).status_code == 404


def test_concurrent_update_is_detected(client, run_db):
    """Optimistic locking: two sessions load the same row; the second write must fail, not overwrite."""

    async def race(db):
        from app.db import SessionLocal

        first = await db.scalar(select(Submission).where(Submission.status == "draft").limit(1))
        async with SessionLocal() as other_db:
            second = await other_db.get_one(Submission, first.id)
            first.answers = generate_answers(BANKS[0], 3)
            await db.commit()
            second.answers = {}
            with pytest.raises(StaleDataError):
                await other_db.commit()

    run_db(race)
