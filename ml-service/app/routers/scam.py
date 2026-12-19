from fastapi import APIRouter

from app.schemas.scam import ScamCheckRequest, ScamCheckResponse
from app.services import scam_service

router = APIRouter(prefix="/scam", tags=["scam"])


@router.post("/check", response_model=ScamCheckResponse)
async def check(req: ScamCheckRequest):
    return scam_service.classify_message(req.text)

