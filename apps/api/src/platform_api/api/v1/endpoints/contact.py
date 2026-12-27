"""Anonymous contact submissions, persisted before notification delivery."""

import asyncio
import logging
import smtplib
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from platform_shared import get_settings
from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationError, field_validator
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession

from ....cache.redis import get_redis
from ....database.session import get_db_session
from ....email import send_smtp
from ....models.contact import ContactInquiry

router = APIRouter(tags=["public contact"])
logger = logging.getLogger(__name__)
_MAX_BODY = 8192
_SUBJECTS = Literal[
    "General inquiry",
    "Technical support",
    "Sales inquiry",
    "Billing and pricing",
    "Partnerships",
    "Feedback",
    "Other",
]


class ContactRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    company: str | None = Field(default=None, max_length=160)
    subject: _SUBJECTS
    message: str = Field(min_length=1, max_length=2000)
    website: str = Field(default="", max_length=200)  # Hidden honeypot field.

    @field_validator("first_name", "last_name", "message")
    @classmethod
    def reject_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field is required")
        return value


async def _parse_request(request: Request) -> ContactRequest:
    if request.headers.get("content-type", "").split(";", 1)[0].strip() != "application/json":
        raise HTTPException(status_code=415, detail="JSON content type required")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > _MAX_BODY:
            raise HTTPException(status_code=413, detail="Contact request too large")
    try:
        return ContactRequest.model_validate_json(body)
    except ValidationError as error:
        raise HTTPException(status_code=422, detail="Invalid contact request") from error


async def _rate_limit() -> None:
    # The marketing proxy is the only supported public caller; use a shared
    # limit so a forged forwarding header cannot bypass the guard.
    redis = get_redis()
    try:
        key = "ratelimit:public-contact"
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, 60)
        if count > 30:
            raise HTTPException(
                status_code=429,
                detail="Contact rate limit exceeded",
                headers={"Retry-After": "60"},
            )
    except HTTPException:
        raise
    except RedisError as error:
        raise HTTPException(status_code=503, detail="Contact rate limiting unavailable") from error
    finally:
        await redis.aclose()


async def notify_contact(inquiry: ContactInquiry) -> None:
    settings = get_settings()
    recipients = [(inquiry.email, True)]
    if settings.contact_support_email:
        recipients.append((settings.contact_support_email, False))
    for recipient, confirmation in recipients:
        message = EmailMessage()
        message["From"] = settings.smtp_from
        message["To"] = recipient
        message["Subject"] = f"Core inquiry {inquiry.reference}: {inquiry.subject}"
        if confirmation:
            message.set_content(
                f"We received your {inquiry.subject.lower()} inquiry.\n"
                f"Your reference is {inquiry.reference}.\n\nCore"
            )
        else:
            message.set_content(
                f"New Core inquiry {inquiry.reference}\nSubject: {inquiry.subject}\n"
                f"From: {inquiry.first_name} {inquiry.last_name} <{inquiry.email}>\n\n"
                f"{inquiry.message}"
            )
        try:
            await asyncio.to_thread(send_smtp, message)
        except (OSError, smtplib.SMTPException):
            logger.warning("Contact email delivery failed for inquiry %s", inquiry.reference)


@router.post("/api/v1/contact", status_code=201)
async def submit_contact(
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if not get_settings().contact_support_email:
        raise HTTPException(status_code=503, detail="Contact delivery is not configured")
    await _rate_limit()
    payload = await _parse_request(request)
    # Reject honeypot submissions without storing them or sending mail.
    if payload.website:
        raise HTTPException(status_code=422, detail="Invalid contact request")
    inquiry = ContactInquiry(
        id=uuid4(),
        reference=f"CORE-{uuid4().hex[:12].upper()}",
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=str(payload.email),
        company=payload.company or None,
        subject=payload.subject,
        message=payload.message,
        status="Received",
        created_at=datetime.now(UTC),
    )
    session.add(inquiry)
    await session.commit()
    await notify_contact(inquiry)
    return {
        "data": {"reference": inquiry.reference, "status": inquiry.status},
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
