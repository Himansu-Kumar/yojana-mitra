from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_scam_check_flags_fee_and_otp_as_scam():
    r = client.post(
        "/scam/check",
        json={"text": "URGENT! Pay Rs 499 registration fee via UPI and share your OTP at http://pm-yojana.xyz"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["label"] == "scam"
    assert body["score"] >= 0.5
    assert len(body["reasons"]) >= 2


def test_scam_check_marks_official_message_genuine():
    r = client.post(
        "/scam/check",
        json={"text": "Check PM-KISAN installment status on https://pmkisan.gov.in using your Aadhaar."},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["label"] == "genuine"
    assert body["score"] < 0.2

