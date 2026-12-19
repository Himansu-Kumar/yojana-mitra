from fastapi import APIRouter

from app.schemas.search import EmbedRequest, EmbedResponse
from app.services import search_service

router = APIRouter(prefix="/search", tags=["search"])


@router.post("/embed", response_model=EmbedResponse)
async def embed(req: EmbedRequest):
    return EmbedResponse(vectors=search_service.embed_texts(req.texts))

