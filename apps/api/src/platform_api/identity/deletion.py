"""Retry durable Core identity deletion jobs against a configured Keycloak client."""

import logging
from datetime import UTC, datetime, timedelta
from typing import cast
from urllib.parse import quote, urlsplit

import httpx
from platform_shared import get_settings
from sqlalchemy import select

from ..database.engine import SessionFactory
from ..models.identity_deletion import IdentityDeletionJob

logger = logging.getLogger(__name__)


class IdentityDeletionError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _provider_urls(issuer: str, subject: str) -> tuple[str, str]:
    parsed = urlsplit(issuer)
    segments = parsed.path.strip("/").split("/")
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or len(segments) != 2
        or segments[0] != "realms"
        or not segments[1]
        or not subject
    ):
        raise IdentityDeletionError("INVALID_PROVIDER_CONFIGURATION")
    base = f"{parsed.scheme}://{parsed.netloc}"
    realm = quote(segments[1], safe="")
    return (
        f"{base}/realms/{realm}/protocol/openid-connect/token",
        f"{base}/admin/realms/{realm}/users/{quote(subject, safe='')}",
    )


async def delete_upstream_identity(job: IdentityDeletionJob) -> None:
    settings = get_settings()
    issuer = settings.oidc_server_issuer
    client_id = settings.keycloak_deletion_client_id
    secret = settings.keycloak_deletion_client_secret
    if not issuer or not client_id or not secret or not secret.get_secret_value():
        raise IdentityDeletionError("PROVIDER_NOT_CONFIGURED")
    if job.identity_issuer != settings.oidc_issuer:
        raise IdentityDeletionError("IDENTITY_ISSUER_MISMATCH")
    token_url, user_url = _provider_urls(issuer, job.external_subject)

    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            token_response = await client.post(
                token_url,
                data={
                    "grant_type": "client_credentials",
                    "client_id": client_id,
                    "client_secret": secret.get_secret_value(),
                },
            )
            if token_response.status_code != 200:
                raise IdentityDeletionError("PROVIDER_AUTHENTICATION_FAILED")
            token_payload: object = token_response.json()
            if not isinstance(token_payload, dict):
                raise IdentityDeletionError("INVALID_PROVIDER_RESPONSE")
            access_token = cast("dict[str, object]", token_payload).get("access_token")
            if not isinstance(access_token, str) or not access_token:
                raise IdentityDeletionError("INVALID_PROVIDER_RESPONSE")
            deletion = await client.delete(
                user_url,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if deletion.status_code in {204, 404}:
                return
            if deletion.status_code in {401, 403}:
                raise IdentityDeletionError("PROVIDER_PERMISSION_DENIED")
            raise IdentityDeletionError("PROVIDER_DELETION_FAILED")
    except (httpx.HTTPError, ValueError) as error:
        raise IdentityDeletionError("PROVIDER_UNAVAILABLE") from error


async def revoke_upstream_sessions(subject: str, issuer: str) -> None:
    """End every Keycloak session for a verified Core identity."""
    settings = get_settings()
    secret = settings.keycloak_deletion_client_secret
    if (
        not settings.oidc_server_issuer
        or not settings.keycloak_deletion_client_id
        or not secret
        or not secret.get_secret_value()
    ):
        raise IdentityDeletionError("PROVIDER_NOT_CONFIGURED")
    if issuer != settings.oidc_issuer:
        raise IdentityDeletionError("IDENTITY_ISSUER_MISMATCH")
    token_url, user_url = _provider_urls(settings.oidc_server_issuer, subject)
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            token_response = await client.post(
                token_url,
                data={
                    "grant_type": "client_credentials",
                    "client_id": settings.keycloak_deletion_client_id,
                    "client_secret": secret.get_secret_value(),
                },
            )
            if token_response.status_code != 200:
                raise IdentityDeletionError("PROVIDER_AUTHENTICATION_FAILED")
            token_payload: object = token_response.json()
            if not isinstance(token_payload, dict):
                raise IdentityDeletionError("INVALID_PROVIDER_RESPONSE")
            access_token = cast("dict[str, object]", token_payload).get("access_token")
            if not isinstance(access_token, str) or not access_token:
                raise IdentityDeletionError("INVALID_PROVIDER_RESPONSE")
            result = await client.post(
                f"{user_url}/logout",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if result.status_code == 204:
                return
            if result.status_code in {401, 403}:
                raise IdentityDeletionError("PROVIDER_PERMISSION_DENIED")
            raise IdentityDeletionError("PROVIDER_LOGOUT_FAILED")
    except (httpx.HTTPError, ValueError) as error:
        raise IdentityDeletionError("PROVIDER_UNAVAILABLE") from error


async def process_due_identity_deletions(limit: int = 10) -> dict[str, int]:
    if not get_settings().identity_deletion_enabled:
        return {"completed": 0, "retried": 0}
    completed = 0
    retried = 0
    async with SessionFactory() as session:
        rows = (
            await session.scalars(
                select(IdentityDeletionJob)
                .where(
                    IdentityDeletionJob.status.in_(("pending", "retry")),
                    IdentityDeletionJob.available_at <= datetime.now(UTC),
                )
                .order_by(IdentityDeletionJob.available_at)
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
        ).all()
        for job in rows:
            try:
                await delete_upstream_identity(job)
            except IdentityDeletionError as error:
                job.attempt_count += 1
                job.status = "retry"
                job.last_error_code = error.code
                delay = min(3600, 30 * 2 ** min(job.attempt_count, 7))
                job.available_at = datetime.now(UTC) + timedelta(seconds=delay)
                retried += 1
                logger.warning("Identity deletion job %s will retry (%s)", job.id, error.code)
            else:
                job.status = "completed"
                job.completed_at = datetime.now(UTC)
                job.last_error_code = None
                completed += 1
                logger.info("Identity deletion job %s completed", job.id)
        await session.commit()
    return {"completed": completed, "retried": retried}
