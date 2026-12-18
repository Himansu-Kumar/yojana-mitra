"""The only place ml-service talks to the AI provider (Sarvam AI).
Swap providers here without touching the routers or other services.

- Chat:        POST /v1/chat/completions            (sarvam-105b, JSON output)
- Documents:   POST /doc-ai/v1/job/extract → poll /status → GET /results   (Sarvam Vision)
Docs: https://docs.sarvam.ai
"""

import asyncio
import json
import re

import httpx
from fastapi import HTTPException

from app.core.config import get_settings

# Tests swap this for httpx.MockTransport so no real request is made.
_transport: httpx.AsyncBaseTransport | None = None

DOC_TERMINAL = {"completed", "partially_completed", "failed", "rejected"}


def is_configured() -> bool:
    return bool(get_settings().sarvam_api_key.strip())


def _client(timeout: float) -> httpx.AsyncClient:
    settings = get_settings()
    key = settings.sarvam_api_key.strip()
    if not key:
        raise HTTPException(status_code=503, detail="SARVAM_API_KEY is not set in ml-service/.env")
    return httpx.AsyncClient(
        base_url=settings.sarvam_base_url.rstrip("/"),
        # The docs show both header styles; sending both works for every Sarvam endpoint.
        headers={"api-subscription-key": key, "Authorization": f"Bearer {key}"},
        timeout=timeout,
        transport=_transport,
    )


def _error_message(resp: httpx.Response) -> str:
    try:
        body = resp.json()
    except ValueError:
        return resp.text[:200]
    err = body.get("error") if isinstance(body, dict) else None
    if isinstance(err, dict) and err.get("message"):
        return str(err["message"])
    if isinstance(body, dict):
        return str(body.get("detail") or body.get("message") or body)[:200]
    return str(body)[:200]


def _check(resp: httpx.Response) -> None:
    """Turns a Sarvam error into an HTTPException the server understands (503 = not usable, explain to user)."""
    if resp.is_success:
        return
    msg = _error_message(resp)
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=503, detail=f"Sarvam AI rejected SARVAM_API_KEY: {msg}")
    if resp.status_code == 402:
        raise HTTPException(status_code=503, detail=f"Sarvam AI account has no credits left: {msg}")
    if resp.status_code == 429:
        raise HTTPException(status_code=503, detail="Sarvam AI rate limit reached. Try again in a minute.")
    if resp.status_code in (413, 422):
        raise HTTPException(status_code=422, detail=f"Sarvam AI could not read this file: {msg}")
    raise HTTPException(status_code=502, detail=f"Sarvam AI request failed ({resp.status_code}): {msg}")


# ---------------- chat ----------------

_THINK = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_json_reply(text: str | None) -> dict:
    """Parses the model's JSON reply, tolerating reasoning tags, code fences or text around the object."""
    t = _FENCE.sub("", _THINK.sub("", text or "").strip()).strip()
    try:
        data = json.loads(t)
    except json.JSONDecodeError:
        start, end = t.find("{"), t.rfind("}")
        if start == -1 or end <= start:
            raise HTTPException(status_code=502, detail="LLM returned invalid JSON")
        try:
            data = json.loads(t[start : end + 1])
        except json.JSONDecodeError as e:
            raise HTTPException(status_code=502, detail="LLM returned invalid JSON") from e
    if not isinstance(data, dict):
        raise HTTPException(status_code=502, detail="LLM returned invalid JSON")
    return data


async def generate_json(prompt: str, system: str, schema: dict | None = None, temperature: float = 0.2) -> dict:
    """Calls the Sarvam chat model and returns the JSON object it replies with.
    With `schema`, Sarvam constrains the output to that JSON Schema."""
    settings = get_settings()
    body: dict = {
        "model": settings.sarvam_chat_model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        "temperature": temperature,
        "max_tokens": settings.sarvam_max_tokens,
        "response_format": (
            {"type": "json_schema", "json_schema": {"name": "reply", "schema": schema, "strict": True}}
            if schema
            else {"type": "json_object"}
        ),
    }
    if settings.sarvam_reasoning_effort.strip():
        body["reasoning_effort"] = settings.sarvam_reasoning_effort.strip()

    async with _client(settings.sarvam_chat_timeout_s) as client:
        try:
            resp = await client.post("/v1/chat/completions", json=body)
        except httpx.HTTPError as e:  # network, timeout
            raise HTTPException(status_code=502, detail=f"LLM request failed: {e}") from e
    _check(resp)

    try:
        content = resp.json()["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise HTTPException(status_code=502, detail="LLM returned an unexpected response") from e
    return parse_json_reply(content)


# ---------------- documents (Sarvam Vision via Document AI) ----------------


async def extract_document(data: bytes, mime_type: str, filename: str, schema: dict) -> dict:
    """Runs a Document AI extract job and returns the extracted fields (a flat dict keyed like `schema`).
    Jobs are asynchronous: create → poll status → fetch results."""
    settings = get_settings()
    loop = asyncio.get_running_loop()
    deadline = loop.time() + settings.sarvam_doc_timeout_s

    async with _client(30) as client:
        try:
            resp = await client.post(
                "/doc-ai/v1/job/extract",
                files={"file": (filename, data, mime_type)},
                data={
                    "schema": json.dumps(schema),
                    "language": settings.sarvam_doc_language,
                    "output_format": "json",
                },
            )
            _check(resp)
            job_id = resp.json().get("job_id")
            if not job_id:
                raise HTTPException(status_code=502, detail="Sarvam AI did not return a job id")

            while True:
                status_resp = await client.get(f"/doc-ai/v1/job/{job_id}/status")
                _check(status_resp)
                status = status_resp.json().get("status")
                if status in DOC_TERMINAL:
                    break
                if loop.time() > deadline:
                    raise HTTPException(status_code=504, detail="Reading the document took too long. Try again.")
                await asyncio.sleep(settings.sarvam_doc_poll_s)

            if status in ("failed", "rejected"):
                raise HTTPException(status_code=422, detail="Sarvam AI could not read this document")

            result_resp = await client.get(f"/doc-ai/v1/job/{job_id}/results")
            _check(result_resp)
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"Document reading failed: {e}") from e

    result = result_resp.json().get("result")
    if isinstance(result, list):  # one entry per file; we send one file
        result = result[0] if result else {}
    if not isinstance(result, dict):
        return {}
    # Unwrap a single nested object if the fields come back grouped
    if not (result.keys() & schema.get("properties", {}).keys()) and len(result) == 1:
        inner = next(iter(result.values()))
        if isinstance(inner, dict):
            result = inner
    return result
