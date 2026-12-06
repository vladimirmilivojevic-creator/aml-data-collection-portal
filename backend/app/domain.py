"""Business rules: which questions are visible, how answers are validated and how risk is scored.

Everything here is a pure function of the survey definition (JSON) and the answers (a dict),
with no database and no HTTP, so the rules are easy to test and to explain.
The Angular form applies the same rules for live feedback; the API applies them again on submit,
because the server is the authority. ``shared/validation-cases.json`` keeps both sides in agreement.
"""

import math
from collections.abc import Iterator
from typing import Any

Answers = dict[str, Any]
Definition = dict[str, Any]

MESSAGES = {
    "required": {"en": "This answer is required.", "de": "Diese Angabe ist erforderlich."},
    "number": {"en": "Enter a number.", "de": "Bitte eine Zahl eingeben."},
    "integer": {"en": "Enter a whole number.", "de": "Bitte eine ganze Zahl eingeben."},
    "min": {"en": "Must be at least {limit}.", "de": "Muss mindestens {limit} sein."},
    "max": {"en": "Must be at most {limit}.", "de": "Darf höchstens {limit} sein."},
    "option": {"en": "Choose one of the options.", "de": "Bitte eine der Optionen wählen."},
    "boolean": {"en": "Answer yes or no.", "de": "Bitte mit Ja oder Nein antworten."},
    "text": {"en": "Enter text.", "de": "Bitte Text eingeben."},
    "table": {
        "en": "Fill in every cell with a whole number of 0 or more.",
        "de": "Bitte jede Zelle mit einer ganzen Zahl ab 0 ausfüllen.",
    },
}


def questions(definition: Definition) -> Iterator[dict[str, Any]]:
    for section in definition["sections"]:
        yield from section["questions"]


def is_visible(question: dict[str, Any], answers: Answers) -> bool:
    """Conditional questions: shown only when another answer has a given value."""
    condition = question.get("visibleIf")
    return condition is None or answers.get(condition["question"]) == condition["equals"]


def is_empty(value: Any) -> bool:
    if isinstance(value, dict):  # table: empty when no cell is filled
        return all(is_empty(cell) for row in value.values() for cell in (row or {}).values())
    return value is None or value == ""


def clean_answers(definition: Definition, answers: Answers) -> Answers:
    """Keep only answers to known questions that are currently visible (hidden answers would be stale)."""
    return {
        q["key"]: answers[q["key"]]
        for q in questions(definition)
        if q["key"] in answers and not is_empty(answers[q["key"]]) and is_visible(q, answers)
    }


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _issue(question: str | None, code: str, message: dict[str, str], limit: float | None = None) -> dict[str, Any]:
    if limit is not None:
        message = {lang: text.format(limit=f"{limit:g}") for lang, text in message.items()}
    return {"question": question, "rule": None, "code": code, "message": message}


def check_value(question: dict[str, Any], value: Any) -> dict[str, Any] | None:
    """Type and range check for one answered question. Returns an issue or None."""
    key, kind = question["key"], question["type"]
    if kind in ("integer", "number", "percent"):
        if not _is_number(value):
            return _issue(key, "number", MESSAGES["number"])
        if kind == "integer" and not float(value).is_integer():
            return _issue(key, "integer", MESSAGES["integer"])
        low = 0 if kind == "percent" else question.get("min")
        high = 100 if kind == "percent" else question.get("max")
        if low is not None and value < low:
            return _issue(key, "min", MESSAGES["min"], low)
        if high is not None and value > high:
            return _issue(key, "max", MESSAGES["max"], high)
    elif kind == "select":
        if value not in [option["value"] for option in question["options"]]:
            return _issue(key, "option", MESSAGES["option"])
    elif kind == "boolean":
        if not isinstance(value, bool):
            return _issue(key, "boolean", MESSAGES["boolean"])
    elif kind == "text":
        if not isinstance(value, str):
            return _issue(key, "text", MESSAGES["text"])
    elif kind == "table":
        cells = [table_cell(value, row["key"], col["key"]) for row in question["rows"] for col in question["columns"]]
        if any(
            cell is not None and not (_is_number(cell) and cell >= 0 and float(cell).is_integer()) for cell in cells
        ):
            return _issue(key, "table", MESSAGES["table"])
    return None


def table_cell(table: Any, row: str, column: str) -> Any:
    if not isinstance(table, dict) or not isinstance(table.get(row), dict):
        return None
    return table[row].get(column)


def _number(answers: Answers, key: str) -> float | None:
    value = answers.get(key)
    return value if _is_number(value) else None


def rule_holds(rule: dict[str, Any], answers: Answers, definition: Definition) -> bool | None:
    """True or False once every input of the rule is answered; None while the form is incomplete."""
    if rule["type"] == "sum":
        parts = [_number(answers, key) for key in rule["parts"]]
        total = _number(answers, rule["equals"])
        if total is None or any(part is None for part in parts):
            return None
        return math.isclose(sum(parts), total)

    if rule["type"] == "column_sum":
        table_question = next(q for q in questions(definition) if q["key"] == rule["table"])
        cells = [table_cell(answers.get(rule["table"]), row["key"], rule["column"]) for row in table_question["rows"]]
        total = _number(answers, rule["equals"])
        if total is None or not all(_is_number(cell) for cell in cells):
            return None
        return math.isclose(sum(cells), total)

    if rule["type"] == "lte":
        left, right = _number(answers, rule["left"]), _number(answers, rule["right"])
        if left is None or right is None:
            return None
        return left <= right

    raise ValueError(f"Unknown rule type: {rule['type']}")


def validate(definition: Definition, answers: Answers, final: bool) -> list[dict[str, Any]]:
    """All problems with the answers. ``final=True`` (submit) also reports missing required answers."""
    issues = []
    for question in questions(definition):
        if not is_visible(question, answers):
            continue
        value = answers.get(question["key"])
        if is_empty(value):
            if final and question.get("required"):
                issues.append(_issue(question["key"], "required", MESSAGES["required"]))
            continue
        problem = check_value(question, value)
        if problem is None and final and question["type"] == "table" and question.get("required"):
            cells = [table_cell(value, r["key"], c["key"]) for r in question["rows"] for c in question["columns"]]
            if any(cell is None for cell in cells):
                problem = _issue(question["key"], "table", MESSAGES["table"])
        if problem:
            issues.append(problem)

    for rule in definition.get("rules", []):
        if rule_holds(rule, answers, definition) is False:
            issues.append({"question": None, "rule": rule["id"], "code": "rule", "message": rule["message"]})
    return issues


# --- Risk scoring -------------------------------------------------------------------------------
# Every indicator becomes a score from 1 (low risk) to 4 (high risk), the scale the AMLA methodology uses.
# Inherent risk = weighted mean of exposure indicators; controls = weighted mean of control indicators
# (4 = weak controls); residual risk = average of the two.


def threshold_score(value: float, thresholds: list[float], higher_is_better: bool = False) -> int:
    """One point for every threshold the value crosses: 1 + number of crossed thresholds."""
    if higher_is_better:
        return 1 + sum(value < threshold for threshold in thresholds)
    return 1 + sum(value >= threshold for threshold in thresholds)


def measure(indicator: dict[str, Any], answers: Answers) -> float:
    spec = indicator["measure"]
    if spec["type"] == "ratio":
        denominator = _number(answers, spec["denominator"]) or 0
        return 100 * (_number(answers, spec["numerator"]) or 0) / denominator if denominator else 0.0
    if spec["type"] == "value":
        return float(_number(answers, spec["question"]) or 0)  # hidden questions count as 0
    raise ValueError(f"Unknown measure type: {spec['type']}")


def score_indicator(indicator: dict[str, Any], answers: Answers) -> dict[str, Any]:
    spec = indicator["measure"]
    if spec["type"] == "choice":
        value: Any = answers.get(spec["question"])
        score = spec["scores"][value]
    else:
        value = round(measure(indicator, answers), 2)
        score = threshold_score(value, indicator["thresholds"], indicator.get("higher_is_better", False))
    return {
        "key": indicator["key"],
        "group": indicator["group"],
        "value": value,
        "score": score,
        "weight": indicator["weight"],
    }


def weighted_mean(scored: list[dict[str, Any]]) -> float:
    total_weight = sum(item["weight"] for item in scored)
    return round(sum(item["score"] * item["weight"] for item in scored) / total_weight, 2)


def risk_band(definition: Definition, residual: float) -> str:
    return next(band["label"] for band in definition["bands"] if residual <= band["max"])


def score_submission(definition: Definition, answers: Answers) -> dict[str, Any]:
    """Score complete, valid answers. Returns the three scores, the band and every indicator."""
    indicators = [score_indicator(indicator, answers) for indicator in definition["indicators"]]
    inherent = weighted_mean([i for i in indicators if i["group"] == "inherent"])
    controls = weighted_mean([i for i in indicators if i["group"] == "controls"])
    residual = round((inherent + controls) / 2, 2)
    return {
        "inherent_risk": inherent,
        "controls_score": controls,
        "residual_risk": residual,
        "risk_band": risk_band(definition, residual),
        "indicators": indicators,
    }
