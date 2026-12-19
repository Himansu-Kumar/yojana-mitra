from typing import Any

from pydantic import BaseModel, Field


class RulesExtractRequest(BaseModel):
    eligibilityText: str = Field(..., min_length=5, max_length=8000)


class RulesExtractResponse(BaseModel):
    rules: list[dict[str, Any]]

