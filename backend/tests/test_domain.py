"""Business rules without database or HTTP: visibility, validation and scoring."""

import json
from pathlib import Path

import pytest

from app import domain
from app.seed import BANKS, SCHEMA_FILE, generate_answers

CONTRACT = json.loads((Path(__file__).parents[2] / "shared" / "validation-cases.json").read_text(encoding="utf-8"))
SURVEY = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))


def issue_keys(issues: list[dict]) -> list[str]:
    return sorted(f"rule:{i['rule']}" if i["rule"] else f"{i['question']}:{i['code']}" for i in issues)


@pytest.mark.parametrize("case", CONTRACT["cases"], ids=lambda case: case["name"])
def test_shared_validation_contract(case):
    """The Angular form runs the same cases (survey-engine.spec.ts), so both sides agree."""
    answers = {**(CONTRACT["valid_answers"] if case.get("use_valid_answers") else {}), **case["answers"]}
    assert issue_keys(domain.validate(CONTRACT["definition"], answers, case["final"])) == case["expected"]


def test_messages_are_translated_and_show_limits():
    [issue] = domain.validate(CONTRACT["definition"], {"high": -1}, final=False)
    assert issue["message"] == {"en": "Must be at least 0.", "de": "Muss mindestens 0 sein."}


def test_clean_answers_drops_hidden_unknown_and_empty_values():
    answers = {"has_crypto": False, "crypto_volume": 5, "unknown": 1, "total": None, "low": 3}
    assert domain.clean_answers(CONTRACT["definition"], answers) == {"has_crypto": False, "low": 3}


def test_unknown_rule_type_is_a_programming_error():
    with pytest.raises(ValueError):
        domain.rule_holds({"type": "median"}, {}, CONTRACT["definition"])


@pytest.mark.parametrize(
    ("value", "expected"),
    [(0, 1), (2.99, 1), (3, 2), (5.5, 2), (6, 3), (10, 4), (55, 4)],
)
def test_threshold_score_counts_crossed_thresholds(value, expected):
    assert domain.threshold_score(value, [3, 6, 10]) == expected


@pytest.mark.parametrize(("value", "expected"), [(100, 1), (95, 1), (90, 2), (80, 3), (50, 4)])
def test_threshold_score_when_higher_is_better(value, expected):
    assert domain.threshold_score(value, [95, 85, 70], higher_is_better=True) == expected


def test_seed_answers_pass_every_rule_of_the_real_survey():
    for bank in BANKS:
        for period in range(4):
            assert domain.validate(SURVEY, generate_answers(bank, period), final=True) == []


def test_score_submission_combines_inherent_risk_and_controls():
    answers = generate_answers(BANKS[0], 0)
    result = domain.score_submission(SURVEY, answers)

    inherent = [i for i in result["indicators"] if i["group"] == "inherent"]
    controls = [i for i in result["indicators"] if i["group"] == "controls"]
    assert len(inherent) == 8 and len(controls) == 5
    assert result["inherent_risk"] == domain.weighted_mean(inherent)
    assert result["residual_risk"] == round((result["inherent_risk"] + result["controls_score"]) / 2, 2)
    assert 1 <= result["residual_risk"] <= 4
    assert result["risk_band"] == domain.risk_band(SURVEY, result["residual_risk"])


def test_ratio_indicator_and_hidden_value():
    answers = generate_answers(BANKS[1], 0)  # no crypto services
    scored = {i["key"]: i for i in domain.score_submission(SURVEY, answers)["indicators"]}
    expected_share = round(100 * answers["customers_high_risk"] / answers["customers_total"], 2)
    assert scored["high_risk_customers"]["value"] == expected_share
    assert scored["crypto_exposure"] == {
        "key": "crypto_exposure",
        "group": "inherent",
        "value": 0.0,
        "score": 1,
        "weight": 1,
    }
    assert scored["monitoring"]["value"] == "automated" and scored["monitoring"]["score"] == 1


def test_ratio_with_zero_denominator_is_zero():
    indicator = {"measure": {"type": "ratio", "numerator": "a", "denominator": "b"}}
    assert domain.measure(indicator, {"a": 5, "b": 0}) == 0.0
    with pytest.raises(ValueError):
        domain.measure({"measure": {"type": "magic"}}, {})


@pytest.mark.parametrize(
    ("residual", "band"),
    [(1.0, "Low"), (1.75, "Low"), (2.4, "Medium-low"), (3.0, "Medium-high"), (3.26, "High"), (4.0, "High")],
)
def test_risk_bands(residual, band):
    assert domain.risk_band(SURVEY, residual) == band
