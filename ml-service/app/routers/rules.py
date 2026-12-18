from fastapi import APIRouter

from app.schemas.rules import RulesExtractRequest, RulesExtractResponse
from app.services import rules_service

router = APIRouter(prefix="/rules", tags=["rules"])


@router.post("/extract", response_model=RulesExtractResponse)
async def extract(req: RulesExtractRequest):
    rules = await rules_service.extract_rules(req.eligibilityText)
    return RulesExtractResponse(rules=rules)

