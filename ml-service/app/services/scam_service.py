"""Rule + weighted keyword baseline classifier for welfare scheme scam detection."""

import re

from app.schemas.scam import ScamCheckResponse

_HIGH_RISK_PATTERNS: list[tuple[re.Pattern[str], float, str]] = [
    (
        re.compile(r"\b(pay|fee|charges|deposit|registration fee|processing fee|upi|paytm|gpay|phonepe|qr code)\b", re.I),
        0.35,
        "Asks for money, a registration/processing fee, or UPI payment",
    ),
    (
        re.compile(r"\b(otp|pin|cvv|password|mpin|bank account number|atm card)\b", re.I),
        0.4,
        "Asks for sensitive banking details like OTP, PIN, or password",
    ),
    (
        re.compile(r"\b(lottery|winner|won rs|prize|lucky draw|congratulations you have won)\b", re.I),
        0.35,
        "Uses lottery or prize-winner language",
    ),
    (
        re.compile(r"(https?://\S*\.(?:xyz|tk|ml|ga|cf|top|click|loan|buzz)\b|\bbit\.ly/|\btinyurl\.com/)", re.I),
        0.35,
        "Contains a shortened or unofficial lookalike link",
    ),
]

_MEDIUM_RISK_PATTERNS: list[tuple[re.Pattern[str], float, str]] = [
    (
        re.compile(r"\b(urgent|last date today|expire today|immediately|within 24 hours|account blocked|suspended)\b", re.I),
        0.2,
        "Creates artificial urgency to rush you into clicking or paying",
    ),
    (
        re.compile(r"\b(forward to \d+ people|share with \d+ friends|whatsapp group)\b", re.I),
        0.25,
        "Asks you to forward the message to others",
    ),
    (
        re.compile(r"\b(free laptop|free mobile|free scooter|guaranteed approval|100% guarantee)\b", re.I),
        0.25,
        "Promises guaranteed approval or free gifts",
    ),
    (
        re.compile(r"(पैसे|शुल्क|फीस|ओटीपी|तुरंत|लॉटरी|इनाम)"),
        0.3,
        "Contains high-risk Hindi keywords (fee, OTP, urgency, or prize)",
    ),
]

_OFFICIAL_LINK_RE = re.compile(r"https?://(?:[a-z0-9-]+\.)*(?:gov\.in|nic\.in)\b", re.I)


def classify_message(text: str) -> ScamCheckResponse:
    score = 0.0
    reasons: list[str] = []

    for pattern, weight, reason in _HIGH_RISK_PATTERNS + _MEDIUM_RISK_PATTERNS:
        if pattern.search(text):
            score += weight
            reasons.append(reason)

    has_official_link = bool(_OFFICIAL_LINK_RE.search(text))
    if has_official_link:
        score = max(0.0, score - 0.25)

    score = round(min(1.0, score), 2)

    if score >= 0.5:
        label = "scam"
        advice = "Do NOT pay, share OTP/bank details, or click the link. Always apply only on the official .gov.in portal."
    elif score >= 0.2:
        label = "suspicious"
        advice = "Be careful. Verify this scheme on myscheme.gov.in or the official portal before sharing any details."
    else:
        label = "genuine"
        if not reasons:
            reasons.append(
                "References an official .gov.in/.nic.in domain and shows no payment or OTP red flags"
                if has_official_link
                else "No common payment, OTP, or phishing red flags detected"
            )
        advice = "Looks safe, but still double-check that any application link ends in .gov.in or .nic.in."

    return ScamCheckResponse(label=label, score=score, reasons=reasons, advice=advice)

