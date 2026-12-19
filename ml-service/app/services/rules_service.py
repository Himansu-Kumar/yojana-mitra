"""Extracts machine-checkable eligibility rules from raw scheme eligibility text via LLM."""

from typing import Any

from app.services import llm

ALLOWED_FIELDS = {
    "age": "number",
    "gender": ["male", "female", "other"],
    "state": "string",
    "area": ["rural", "urban"],
    "category": ["general", "obc", "sc", "st", "ews"],
    "annualIncome": "number",
    "occupation": [
        "farmer",
        "agri_labourer",
        "daily_wage",
        "street_vendor",
        "artisan",
        "self_employed",
        "salaried",
        "student",
        "homemaker",
        "unemployed",
        "retired",
        "other",
    ],
    "maritalStatus": ["single", "married", "widowed", "divorced"],
    "hasDisability": "boolean",
    "isBPL": "boolean",
    "ownsPuccaHouse": "boolean",
    "landHoldingAcres": "number",
    "paysIncomeTax": "boolean",
    "isGovtEmployee": "boolean",
    "isPregnantOrNewMother": "boolean",
}

ALLOWED_OPS = {"eq", "in", "lte", "gte", "between"}

SYSTEM = """You convert Indian government scheme eligibility text into machine-checkable JSON rules.

Allowed fields and types:
- age: number
- gender: "male" | "female" | "other"
- state: string (e.g. "Odisha")
- area: "rural" | "urban"
- category: "general" | "obc" | "sc" | "st" | "ews"
- annualIncome: number (in INR, e.g. 250000 for 2.5 lakh)
- occupation: "farmer" | "agri_labourer" | "daily_wage" | "street_vendor" | "artisan" | "self_employed" | "salaried" | "student" | "homemaker" | "unemployed" | "retired" | "other"
- maritalStatus: "single" | "married" | "widowed" | "divorced"
- hasDisability: boolean
- isBPL: boolean
- ownsPuccaHouse: boolean
- landHoldingAcres: number
- paysIncomeTax: boolean
- isGovtEmployee: boolean
- isPregnantOrNewMother: boolean

Allowed operators:
- eq: exact match (string, number, or boolean)
- in: array of allowed values (for enum or string fields)
- lte: number <= value
- gte: number >= value
- between: [min, max] (for number fields)

Each rule must be either:
1. {"field": "<field>", "op": "<op>", "value": <value>, "label": "<short human-readable label>"}
2. {"anyOf": [<rule>, ...], "label": "<short human-readable label>"}

Skip conditions that cannot be represented using the allowed fields above.
Return JSON: {"rules": [...]}"""

RULES_SCHEMA = {
    "type": "object",
    "properties": {
        "rules": {
            "type": "array",
            "items": {"type": "object"},
        }
    },
    "required": ["rules"],
    "additionalProperties": False,
}


def _sanitize_leaf(rule: dict[str, Any]) -> dict[str, Any] | None:
    field = rule.get("field")
    op = rule.get("op")
    label = rule.get("label")
    value = rule.get("value")
    if field not in ALLOWED_FIELDS or op not in ALLOWED_OPS or not isinstance(label, str) or not label.strip():
        return None

    spec = ALLOWED_FIELDS[field]
    if op == "between":
        if not (isinstance(value, list) and len(value) == 2 and all(isinstance(v, (int, float)) for v in value)):
            return None
        if spec != "number":
            return None
    elif op in ("lte", "gte"):
        if spec != "number" or isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
    elif op == "in":
        if not isinstance(value, list) or len(value) == 0:
            return None
        if isinstance(spec, list):
            value = [v for v in value if v in spec]
            if not value:
                return None
    elif op == "eq":
        if spec == "boolean" and not isinstance(value, bool):
            return None
        if spec == "number" and (isinstance(value, bool) or not isinstance(value, (int, float))):
            return None
        if isinstance(spec, list) and value not in spec:
            return None
        if spec == "string" and (not isinstance(value, str) or not value.strip()):
            return None

    return {"field": field, "op": op, "value": value, "label": label.strip()}


def sanitize_rules(raw_rules: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_rules, list):
        return []
    cleaned: list[dict[str, Any]] = []
    for item in raw_rules:
        if not isinstance(item, dict):
            continue
        if "anyOf" in item:
            label = item.get("label")
            inner = item.get("anyOf")
            if isinstance(label, str) and label.strip() and isinstance(inner, list):
                valid_inner = [r for r in (_sanitize_leaf(x) for x in inner if isinstance(x, dict)) if r is not None]
                if valid_inner:
                    cleaned.append({"anyOf": valid_inner, "label": label.strip()})
        else:
            leaf = _sanitize_leaf(item)
            if leaf is not None:
                cleaned.append(leaf)
    return cleaned


async def extract_rules(eligibility_text: str) -> list[dict[str, Any]]:
    data = await llm.generate_json(
        prompt=f"ELIGIBILITY TEXT:\n{eligibility_text.strip()}",
        system=SYSTEM,
        schema=RULES_SCHEMA,
    )
    return sanitize_rules(data.get("rules", []))

