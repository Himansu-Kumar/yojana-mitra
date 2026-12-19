from typing import Literal

from pydantic import BaseModel, Field


class ScamCheckRequest(BaseModel):
    text: str = Field(..., min_length=5, max_length=5000)


class ScamCheckResponse(BaseModel):
    label: Literal["scam", "suspicious", "genuine"]
    score: float = Field(..., ge=0.0, le=1.0)
    reasons: list[str]
    advice: str

