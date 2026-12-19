import json
import math

import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.services import llm
from app.services.rules_service import sanitize_rules

client = TestClient(app)


def _cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def test_embed_returns_normalized_vectors_and_semantic_similarity():
    r = client.post(
        "/search/embed",
        json={
            "texts": [
                "farmer loan Odisha",
                "Kisan credit card agriculture financial assistance",
                "Old age pension for senior citizens",
            ]
        },
    )
    assert r.status_code == 200
    vectors = r.json()["vectors"]
    assert len(vectors) == 3
    assert len(vectors[0]) == 256
    # Normalized
    norm = math.sqrt(sum(v * v for v in vectors[0]))
    assert abs(norm - 1.0) < 1e-4
    # Farmer loan should be closer to Kisan credit card than to senior pension
    sim_farmer = _cosine(vectors[0], vectors[1])
    sim_pension = _cosine(vectors[0], vectors[2])
    assert sim_farmer > sim_pension


def test_sanitize_rules_drops_invalid_fields_and_keeps_valid():
    raw = [
        {"field": "annualIncome", "op": "lte", "value": 250000, "label": "Income up to 2.5 lakh"},
        {"field": "unknownField", "op": "eq", "value": "x", "label": "Invalid"},
        {
            "anyOf": [
                {"field": "category", "op": "in", "value": ["sc", "st", "invalid_cat"], "label": "SC or ST"},
            ],
            "label": "SC/ST",
        },
    ]
    cleaned = sanitize_rules(raw)
    assert len(cleaned) == 2
    assert cleaned[0]["field"] == "annualIncome"
    assert cleaned[1]["anyOf"][0]["value"] == ["sc", "st"]


def test_rules_extract_endpoint_with_mock_llm(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    from app.core.config import get_settings
    get_settings.cache_clear()

    def handler(request: httpx.Request) -> httpx.Response:
        payload = {
            "choices": [
                {
                    "message": {
                        "content": json.dumps({
                            "rules": [
                                {"field": "age", "op": "between", "value": [18, 40], "label": "Age 18 to 40"},
                                {"field": "occupation", "op": "eq", "value": "farmer", "label": "Farmer"},
                            ]
                        })
                    }
                }
            ]
        }
        return httpx.Response(200, json=payload)

    llm._transport = httpx.MockTransport(handler)
    try:
        r = client.post("/rules/extract", json={"eligibilityText": "Farmers aged 18 to 40 years."})
        assert r.status_code == 200
        rules = r.json()["rules"]
        assert len(rules) == 2
        assert rules[0]["field"] == "age"
        assert rules[1]["value"] == "farmer"
    finally:
        llm._transport = None
        get_settings.cache_clear()

