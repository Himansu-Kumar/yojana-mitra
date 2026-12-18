"""Reads ID / income documents and returns profile fields.

Primary engine: Sarvam Vision (Sarvam AI Document AI), built for Indian documents and Indic scripts.
Fallback: Tesseract + regex, if pytesseract and the Tesseract program are installed.
"""

import io
import re
from datetime import datetime

from fastapi import HTTPException

from app.schemas.ocr import ExtractedFields, ExtractResponse
from app.services import llm

DOC_TYPES = ("aadhaar", "pan", "income_certificate", "caste_certificate", "ration_card")

_EMPTY = "Leave empty if not clearly visible; do not guess."

# Schema for Sarvam Document AI "extract" (every field needs a type and a description)
EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "documentType": {
            "type": "string",
            "enum": [*DOC_TYPES, "unknown"],
            "description": "Kind of Indian document: aadhaar, pan, income_certificate, caste_certificate, "
            "ration_card, or unknown",
        },
        "name": {"type": "string", "description": f"Full name of the person the document belongs to. {_EMPTY}"},
        "dateOfBirth": {"type": "string", "description": f"Date of birth in YYYY-MM-DD format. {_EMPTY}"},
        "gender": {"type": "string", "description": f"Gender: male, female or other. {_EMPTY}"},
        "state": {"type": "string", "description": f"Full name of the Indian state in the address. {_EMPTY}"},
        "district": {"type": "string", "description": f"District in the address. {_EMPTY}"},
        "annualIncome": {
            "type": "number",
            "description": f"Yearly family income in rupees, only from an income certificate. {_EMPTY}",
        },
        "category": {
            "type": "string",
            "description": f"Social category from a caste certificate: general, obc, sc, st or ews. {_EMPTY}",
        },
        "idLast4": {
            "type": "string",
            "description": "ONLY the last 4 characters of the Aadhaar, PAN or other ID number. "
            "Never the full number. Leave empty if not visible.",
        },
    },
}

_NULLISH = (None, "", "null", "none", "n/a", "na", "-")


def _iso_date(value) -> str | None:
    """Accepts YYYY-MM-DD or the Indian DD/MM/YYYY (also with - or .) and returns YYYY-MM-DD."""
    s = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _clean(fields: dict) -> ExtractedFields:
    f = {
        k: v
        for k, v in (fields or {}).items()
        if k in ExtractedFields.model_fields and (str(v).strip().lower() if isinstance(v, str) else v) not in _NULLISH
    }
    if "idLast4" in f:
        digits = re.sub(r"\W", "", str(f["idLast4"]))[-4:]
        f["idLast4"] = digits or None
    if "dateOfBirth" in f:
        f["dateOfBirth"] = _iso_date(f["dateOfBirth"])
    if "annualIncome" in f and isinstance(f["annualIncome"], str):
        digits = re.sub(r"[^\d.]", "", f["annualIncome"])
        f["annualIncome"] = float(digits) if digits else None
    for key in ("gender", "category"):
        if key in f:
            f[key] = str(f[key]).strip().lower()
    try:
        return ExtractedFields(**f)
    except Exception:
        # Drop any field the model got wrong rather than failing the whole request
        safe = {}
        for k, v in f.items():
            try:
                ExtractedFields(**{k: v})
                safe[k] = v
            except Exception:
                pass
        return ExtractedFields(**safe)


def _to_png(data: bytes) -> bytes:
    """Sarvam Document AI takes PDF, PNG and JPG; convert anything else (e.g. WEBP) to PNG."""
    from PIL import Image

    try:
        img = Image.open(io.BytesIO(data))
        out = io.BytesIO()
        img.convert("RGB").save(out, format="PNG")
        return out.getvalue()
    except Exception as e:
        raise HTTPException(status_code=400, detail="Could not open this image") from e


async def extract(data: bytes, mime_type: str) -> ExtractResponse:
    if llm.is_configured():
        if mime_type not in ("application/pdf", "image/png", "image/jpeg"):
            data, mime_type = _to_png(data), "image/png"
        ext = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg"}[mime_type]

        result = await llm.extract_document(data, mime_type, f"document.{ext}", EXTRACT_SCHEMA)
        doc_type = str(result.get("documentType") or "unknown").strip().lower()
        if doc_type not in DOC_TYPES:
            doc_type = "unknown"
        return ExtractResponse(
            documentType=doc_type,
            fields=_clean(result),
            confidence=None,  # Document AI does not return a confidence score
            engine="sarvam",
        )

    return _extract_with_tesseract(data, mime_type)


# ---------------- offline fallback ----------------

DOB_PATTERNS = [
    r"(?:DOB|D\.O\.B|Date of Birth|जन्म तिथि)\s*[:/-]?\s*(\d{2})[/-](\d{2})[/-](\d{4})",
    r"\b(\d{2})[/-](\d{2})[/-](\d{4})\b",
]


def parse_text_fields(text: str) -> tuple[str, ExtractedFields]:
    """Best-effort parsing of OCR text. Pure function: easy to unit test."""
    t = text or ""
    fields: dict = {}

    for pat in DOB_PATTERNS:
        m = re.search(pat, t, re.IGNORECASE)
        if m:
            d, mo, y = m.groups()
            try:
                fields["dateOfBirth"] = datetime(int(y), int(mo), int(d)).strftime("%Y-%m-%d")
                break
            except ValueError:
                continue

    # No \b around Hindi words: Devanagari vowel signs aren't "word" characters for \b
    if re.search(r"\bFEMALE\b|महिला", t, re.IGNORECASE):
        fields["gender"] = "female"
    elif re.search(r"\bMALE\b|पुरुष", t, re.IGNORECASE):
        fields["gender"] = "male"

    aadhaar = re.search(r"\b\d{4}\s?\d{4}\s?(\d{4})\b", t)
    if aadhaar:
        fields["idLast4"] = aadhaar.group(1)

    income = re.search(r"(?:annual income|income)[^\d₹]{0,40}(?:Rs\.?|₹|INR)?\s*([\d,]{4,})", t, re.IGNORECASE)
    if income:
        fields["annualIncome"] = float(income.group(1).replace(",", ""))

    if re.search(r"income certificate|आय प्रमाण", t, re.IGNORECASE):
        doc_type = "income_certificate"
    elif aadhaar or re.search(r"aadhaar|आधार|unique identification", t, re.IGNORECASE):
        doc_type = "aadhaar"
    elif re.search(r"permanent account number|income tax department", t, re.IGNORECASE):
        doc_type = "pan"
    else:
        doc_type = "unknown"

    return doc_type, ExtractedFields(**fields)


def _extract_with_tesseract(data: bytes, mime_type: str) -> ExtractResponse:
    try:
        import pytesseract
        from PIL import Image
    except ImportError as e:
        raise HTTPException(
            status_code=503,
            detail="No OCR engine available: set SARVAM_API_KEY, or install pytesseract + Tesseract",
        ) from e

    if not mime_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Offline OCR supports images only")

    try:
        text = pytesseract.image_to_string(Image.open(io.BytesIO(data)), lang="eng+hin")
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Tesseract failed: {e}") from e

    doc_type, fields = parse_text_fields(text)
    return ExtractResponse(documentType=doc_type, fields=fields, confidence=None, engine="tesseract")
