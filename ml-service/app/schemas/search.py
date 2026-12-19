from pydantic import BaseModel, Field


class EmbedRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=200)


class EmbedResponse(BaseModel):
    vectors: list[list[float]]

