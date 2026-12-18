"""Sarvam AI integration tests. Sarvam's HTTP API is replaced by httpx.MockTransport: no network, no real key."""

import io
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import Settings
from app.main import app
from app.services import llm

client = TestClient(app)


@pytest.fixture
def sarvam(monkeypatch):
    """Fake Sarvam: set `handlers[(method, path)]` to a function(request) -> httpx.Response. Records requests."""
    handlers = {}
    calls = []

    def route(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        path = request.url.path
        for (method, prefix), fn in handlers.items():
            if request.method == method and path.startswith(prefix):
                return fn(request)
        return httpx.Response(404, json={"error": {"message": f"no fake for {path}"}})

    settings = Settings(sarvam_api_key="test-key", sarvam_doc_poll_s=0, _env_file=None)
    monkeypatch.setattr(llm, "get_settings", lambda: settings)
    monkeypatch.setattr(llm, "_transport", httpx.MockTransport(route))
    return handlers, calls


def chat_reply(content: str):
    return lambda _req: httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": content}}]})


SCHEMES = [{"slug": "pm-kisan", "name": "PM-KISAN", "benefit": "₹6,000 per year", "eligibilityStatus": "eligible"}]


def test_health_reports_missing_key(monkeypatch):
    monkeypatch.setattr(llm, "get_settings", lambda: Settings(sarvam_api_key="", _env_file=None))
    assert client.get("/health").json()["llm"] == "missing SARVAM_API_KEY"


def test_chat_without_key_returns_503(monkeypatch):
    monkeypatch.setattr(llm, "get_settings", lambda: Settings(sarvam_api_key="", _env_file=None))
    r = client.post("/chat", json={"message": "hi"})
    assert r.status_code == 503
    assert "SARVAM_API_KEY" in r.json()["detail"]


def test_chat_calls_sarvam_and_drops_invented_citations(sarvam):
    handlers, calls = sarvam
    reply = {"answer": "You can get PM-KISAN.", "citations": ["pm-kisan", "made-up-scheme"]}
    handlers[("POST", "/v1/chat/completions")] = chat_reply(json.dumps(reply))

    r = client.post("/chat", json={"message": "farmer money?", "language": "hi", "schemes": SCHEMES})

    assert r.status_code == 200
    assert r.json() == {"answer": "You can get PM-KISAN.", "citations": ["pm-kisan"]}
    sent = json.loads(calls[0].content)
    assert calls[0].headers["api-subscription-key"] == "test-key"
    assert sent["model"] == "sarvam-105b"
    assert sent["response_format"]["type"] == "json_schema"
    assert sent["messages"][0]["role"] == "system" and "Hindi" in sent["messages"][0]["content"]


def test_chat_bad_key_becomes_503(sarvam):
    handlers, _ = sarvam
    handlers[("POST", "/v1/chat/completions")] = lambda _r: httpx.Response(
        403, json={"error": {"message": "Invalid API key"}}
    )
    r = client.post("/chat", json={"message": "hi"})
    assert r.status_code == 503
    assert "rejected SARVAM_API_KEY" in r.json()["detail"]


def test_parse_json_reply_tolerates_think_tags_and_fences():
    text = '<think>planning...</think>\n```json\n{"answer": "ok", "citations": []}\n```'
    assert llm.parse_json_reply(text) == {"answer": "ok", "citations": []}
    assert llm.parse_json_reply('Here you go: {"answer": "x"} thanks')["answer"] == "x"


def _webp_bytes() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(out, format="WEBP")
    return out.getvalue()


def test_ocr_runs_document_ai_job(sarvam):
    handlers, calls = sarvam
    statuses = iter(["running", "completed"])
    handlers[("POST", "/doc-ai/v1/job/extract")] = lambda _r: httpx.Response(
        201, json={"job_id": "job-1", "status": "pending"}
    )
    handlers[("GET", "/doc-ai/v1/job/job-1/status")] = lambda _r: httpx.Response(200, json={"status": next(statuses)})
    handlers[("GET", "/doc-ai/v1/job/job-1/results")] = lambda _r: httpx.Response(
        200,
        json={
            "result": {
                "documentType": "Aadhaar",
                "name": "Sunita Devi",
                "dateOfBirth": "10/03/1992",  # Indian format must become ISO, not 3 October
                "gender": "FEMALE",
                "idLast4": "1234 5678 9012",  # even if the model returns more, keep only the last 4
                "annualIncome": "",
            }
        },
    )

    r = client.post("/ocr/extract", files={"file": ("id.webp", _webp_bytes(), "image/webp")})

    assert r.status_code == 200, r.text
    body = r.json()
    assert body["engine"] == "sarvam"
    assert body["documentType"] == "aadhaar"
    assert body["fields"]["dateOfBirth"] == "1992-03-10"
    assert body["fields"]["gender"] == "female"
    assert body["fields"]["idLast4"] == "9012"
    assert body["fields"]["annualIncome"] is None

    upload = calls[0]
    assert b"image/png" in upload.content  # WEBP converted, since Document AI takes PDF/PNG/JPG
    assert b'"idLast4"' in upload.content  # schema sent with the job


def test_ocr_failed_job_returns_422(sarvam):
    handlers, _ = sarvam
    handlers[("POST", "/doc-ai/v1/job/extract")] = lambda _r: httpx.Response(201, json={"job_id": "j2"})
    handlers[("GET", "/doc-ai/v1/job/j2/status")] = lambda _r: httpx.Response(200, json={"status": "failed"})

    r = client.post("/ocr/extract", files={"file": ("id.png", b"%PNG-fake", "image/png")})
    assert r.status_code == 422
