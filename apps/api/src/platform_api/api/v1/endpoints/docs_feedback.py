"""Public, anonymous feedback submission for the documentation portal."""

from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession

from ....cache.redis import get_redis
from ....database.session import get_db_session
from ....models.documentation import DocumentationFeedback

router = APIRouter(tags=["public documentation feedback"])

type FeedbackReason = Literal[
    "missing_information",
    "incorrect_instructions",
    "unclear_explanations",
    "outdated_content",
    "broken_examples",
    "other",
]


def _empty_feedback_reasons() -> list[FeedbackReason]:
    return []


_RATE_LIMIT = 120
_RATE_LIMIT_WINDOW_SECONDS = 60
_MAX_REQUEST_BYTES = 8_192


class DocumentationFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_slug: str = Field(
        min_length=1,
        max_length=160,
        pattern=r"^[a-z0-9]+(?:[/-][a-z0-9]+)*$",
    )
    page_version: str = Field(min_length=1, max_length=32, pattern=r"^\d+\.\d+\.\d+$")
    helpful: bool
    reasons: list[FeedbackReason] = Field(
        default_factory=_empty_feedback_reasons,
        max_length=6,
    )
    details: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def validate_feedback(self) -> "DocumentationFeedbackRequest":
        if len(set(self.reasons)) != len(self.reasons):
            raise ValueError("Feedback reasons must be unique")
        if self.helpful and self.reasons:
            raise ValueError("Helpful feedback cannot include improvement reasons")
        return self


async def _enforce_public_rate_limit() -> None:
    redis = get_redis()
    try:
        count = await redis.incr("ratelimit:public-documentation-feedback")
        if count == 1:
            await redis.expire(
                "ratelimit:public-documentation-feedback",
                _RATE_LIMIT_WINDOW_SECONDS,
            )
        if count > _RATE_LIMIT:
            raise HTTPException(
                status_code=429,
                detail="Documentation feedback rate limit exceeded",
                headers={"Retry-After": str(_RATE_LIMIT_WINDOW_SECONDS)},
            )
    except HTTPException:
        raise
    except RedisError as error:
        raise HTTPException(status_code=503, detail="Feedback rate limiting unavailable") from error
    finally:
        await redis.aclose()


async def _parse_feedback_request(request: Request) -> DocumentationFeedbackRequest:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_length = int(content_length)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid content length") from error
        if declared_length < 0:
            raise HTTPException(status_code=400, detail="Invalid content length")
        if declared_length > _MAX_REQUEST_BYTES:
            raise HTTPException(status_code=413, detail="Feedback request is too large")

    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > _MAX_REQUEST_BYTES:
            raise HTTPException(status_code=413, detail="Feedback request is too large")
    try:
        return DocumentationFeedbackRequest.model_validate_json(body)
    except ValidationError as error:
        raise HTTPException(
            status_code=422,
            detail="Invalid documentation feedback request",
        ) from error


@router.post("/public/docs/feedback", status_code=201)
async def submit_documentation_feedback(
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    await _enforce_public_rate_limit()
    payload = await _parse_feedback_request(request)
    details = payload.details.strip() if payload.details else None
    feedback = DocumentationFeedback(
        id=uuid4(),
        page_slug=payload.page_slug,
        page_version=payload.page_version,
        helpful=payload.helpful,
        reasons=payload.reasons,
        details=details or None,
        created_at=datetime.now(UTC),
    )
    session.add(feedback)
    await session.commit()
    return {
        "data": {
            "feedback_id": str(feedback.id),
            "page_slug": feedback.page_slug,
            "page_version": feedback.page_version,
            "helpful": feedback.helpful,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
