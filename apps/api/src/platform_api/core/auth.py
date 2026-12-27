import hashlib
import hmac
import secrets
from datetime import UTC, datetime

from fastapi import Depends, Header, HTTPException, Request
from platform_auth import AuthenticationError, TokenValidator
from platform_shared import get_settings
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database.session import get_db_session
from ..models.auth import (
    ApiKey,
    ApiKeyPermission,
    Permission,
    ServiceAccount,
    ServiceAccountPermission,
)
from ..models.core import User
from .token_revocation import (
    TokenRevocationUnavailable,
    TokenRevoked,
    reject_revoked_token,
)

PERMISSIONS = [
    ("workspace.read", "Read workspace", "workspace", "read"),
    ("workspace.update", "Update workspace", "workspace", "update"),
    ("workspace.archive", "Archive workspace", "workspace", "archive"),
    ("workspace.delete", "Request workspace deletion", "workspace", "delete"),
    (
        "workspace.transfer_ownership",
        "Transfer workspace ownership",
        "workspace",
        "transfer_ownership",
    ),
    ("projects.read", "Read projects", "projects", "read"),
    ("projects.create", "Create projects", "projects", "create"),
    ("projects.update", "Update projects", "projects", "update"),
    ("projects.archive", "Archive projects", "projects", "archive"),
    ("projects.delete", "Delete projects", "projects", "delete"),
    ("projects.members.manage", "Manage project access", "projects", "members_manage"),
    ("environments.read", "Read project environments", "environments", "read"),
    ("environments.manage", "Manage project environments", "environments", "manage"),
    (
        "environment_variables.manage",
        "Manage environment variables",
        "environment_variables",
        "manage",
    ),
    ("project_resources.manage", "Manage project resource limits", "project_resources", "manage"),
    ("members.read", "Read members", "members", "read"),
    ("members.invite", "Invite members", "members", "invite"),
    ("members.update", "Update members", "members", "update"),
    ("members.remove", "Remove members", "members", "remove"),
    ("credentials.read_metadata", "Read credential metadata", "credentials", "read_metadata"),
    ("credentials.create", "Create credentials", "credentials", "create"),
    ("credentials.update", "Update credentials", "credentials", "update"),
    ("credentials.rotate", "Rotate credentials", "credentials", "rotate"),
    ("credentials.delete", "Delete credentials", "credentials", "delete"),
    ("credentials.use", "Use credentials", "credentials", "use"),
    ("api_keys.read", "Read API keys", "api_keys", "read"),
    ("api_keys.create", "Create API keys", "api_keys", "create"),
    ("api_keys.revoke", "Revoke API keys", "api_keys", "revoke"),
    ("service_accounts.read", "Read service accounts", "service_accounts", "read"),
    ("service_accounts.create", "Create service accounts", "service_accounts", "create"),
    ("service_accounts.update", "Update service accounts", "service_accounts", "update"),
    ("service_accounts.delete", "Disable service accounts", "service_accounts", "delete"),
    ("connectors.read", "Read connectors", "connectors", "read"),
    ("connectors.manage", "Manage connectors", "connectors", "manage"),
    ("data_sources.read", "Read data sources", "data_sources", "read"),
    ("data_sources.create", "Create data sources", "data_sources", "create"),
    ("data_sources.update", "Update data sources", "data_sources", "update"),
    ("data_sources.delete", "Delete data sources", "data_sources", "delete"),
    ("pipelines.read", "Read pipelines", "pipelines", "read"),
    ("pipelines.create", "Create pipelines", "pipelines", "create"),
    ("pipelines.update", "Update pipelines", "pipelines", "update"),
    ("pipelines.publish", "Publish pipelines", "pipelines", "publish"),
    ("pipelines.execute", "Execute pipelines", "pipelines", "execute"),
    ("datasets.read", "Read datasets", "datasets", "read"),
    ("datasets.create", "Create datasets", "datasets", "create"),
    ("datasets.update", "Update datasets", "datasets", "update"),
    ("datasets.delete", "Delete datasets", "datasets", "delete"),
    ("storage.connections.read", "Read storage connections", "storage", "read"),
    ("storage.connections.manage", "Manage storage connections", "storage", "manage"),
    ("storage.holds.manage", "Manage storage legal holds", "storage", "manage"),
    ("audit_logs.read", "Read audit logs", "audit_logs", "read"),
    ("monitoring.read", "Read workspace monitoring", "monitoring", "read"),
    ("monitoring.alerts.manage", "Acknowledge workspace alerts", "monitoring", "alerts_manage"),
    ("notifications.manage", "Manage notification channels", "notifications", "manage"),
]


ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "owner": tuple(key for key, *_ in PERMISSIONS),
    "administrator": tuple(
        key
        for key, *_ in PERMISSIONS
        if key not in {"workspace.transfer_ownership", "workspace.delete"}
    ),
    "data_engineer": tuple(
        key
        for key, *_ in PERMISSIONS
        if (
            key.startswith(
                (
                    "connectors.",
                    "data_sources.",
                    "pipelines.",
                    "datasets.",
                    "storage.",
                    "monitoring.",
                    "notifications.",
                )
            )
            and key != "storage.holds.manage"
        )
        or key
        in {
            "workspace.read",
            "audit_logs.read",
            "projects.read",
            "projects.create",
            "projects.update",
            "environments.read",
            "environments.manage",
            "environment_variables.manage",
            "project_resources.manage",
        }
    ),
    "analyst": (
        "workspace.read",
        "projects.read",
        "environments.read",
        "storage.connections.read",
        "datasets.read",
        "pipelines.read",
        "data_sources.read",
        "audit_logs.read",
        "monitoring.read",
    ),
    "ai_developer": (
        "workspace.read",
        "projects.read",
        "environments.read",
        "storage.connections.read",
        "datasets.read",
        "pipelines.read",
        "data_sources.read",
        "monitoring.read",
    ),
    "viewer": (
        "workspace.read",
        "projects.read",
        "environments.read",
        "storage.connections.read",
        "datasets.read",
        "pipelines.read",
        "data_sources.read",
        "monitoring.read",
    ),
}


class Principal:
    def __init__(
        self,
        principal_id: str,
        principal_type: str,
        subject: str,
        issuer: str | None,
        email: str | None,
        name: str | None,
        workspace_id: str | None = None,
        email_verified: bool = False,
        permission_keys: frozenset[str] = frozenset(),
    ) -> None:
        self.principal_id = principal_id
        self.principal_type = principal_type
        self.subject = subject
        self.issuer = issuer
        self.email = email
        self.name = name
        self.workspace_id = workspace_id
        self.email_verified = email_verified
        self.permission_keys = permission_keys


async def get_principal(
    request: Request,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
    session: AsyncSession = Depends(get_db_session),
) -> Principal:
    settings = get_settings()
    if authorization:
        if not authorization.startswith("Bearer ") or not settings.oidc_issuer:
            raise HTTPException(status_code=401, detail="Bearer authentication is unavailable")
        token = authorization.removeprefix("Bearer ").strip()
        validator = TokenValidator(
            settings.oidc_issuer,
            settings.oidc_audience,
            settings.oidc_clock_skew_seconds,
            settings.oidc_jwks_cache_ttl,
            server_issuer=settings.oidc_server_issuer,
            max_token_lifetime_seconds=settings.oidc_access_token_max_lifetime_seconds,
        )
        try:
            claims = await validator.validate(token)
        except AuthenticationError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        try:
            await reject_revoked_token(claims.issuer, claims.subject, claims.issued_at)
        except TokenRevoked as exc:
            raise HTTPException(status_code=401, detail="Session has ended") from exc
        except TokenRevocationUnavailable as exc:
            raise HTTPException(
                status_code=503, detail="Session validation is unavailable"
            ) from exc
        account = await session.scalar(
            select(User).where(
                User.external_identity_id == claims.subject,
                User.identity_issuer == claims.issuer,
            )
        )
        if account is not None and (account.disabled_at is not None or account.status != "active"):
            raise HTTPException(status_code=403, detail="Application account is disabled")
        return Principal(
            principal_id=claims.subject,
            principal_type="user",
            subject=claims.subject,
            issuer=claims.issuer,
            email=claims.email,
            name=claims.name,
            email_verified=claims.email_verified,
        )
    if x_api_key:
        return await validate_api_key(request, x_api_key, session)
    if settings.app_env == "testing" or settings.app_debug:
        return Principal(
            principal_id="local-development",
            principal_type="user",
            subject="local-development",
            issuer="local",
            email="developer@local.invalid",
            name="Local Developer",
        )
    raise HTTPException(status_code=401, detail="Authentication required")


async def validate_api_key(
    request: Request,
    raw_key: str,
    session: AsyncSession,
) -> Principal:
    settings = get_settings()
    secret = settings.api_key_digest_secret
    if not secret:
        raise HTTPException(status_code=503, detail="API key authentication is not configured")
    digest = hmac.new(
        secret.get_secret_value().encode("utf-8"),
        raw_key.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    row = await session.scalar(
        select(ApiKey).where(
            ApiKey.key_hash == digest,
            ApiKey.status == "active",
        )
    )
    if row is None:
        raise HTTPException(status_code=401, detail="Invalid or revoked API key")
    if row.expires_at is not None and row.expires_at <= datetime.now(UTC):
        row.status = "expired"
        await session.commit()
        raise HTTPException(status_code=401, detail="API key expired")

    permission_keys = frozenset(
        (
            await session.execute(
                select(Permission.key)
                .join(ApiKeyPermission, ApiKeyPermission.permission_id == Permission.id)
                .where(ApiKeyPermission.api_key_id == row.id)
            )
        ).scalars()
    )
    service_account_name = None
    if row.service_account_id is not None:
        service_account = await session.scalar(
            select(ServiceAccount).where(
                ServiceAccount.id == row.service_account_id,
                ServiceAccount.workspace_id == row.workspace_id,
                ServiceAccount.status == "active",
                ServiceAccount.disabled_at.is_(None),
            )
        )
        if service_account is None:
            raise HTTPException(status_code=401, detail="API key identity is unavailable")
        service_account_permissions = frozenset(
            (
                await session.execute(
                    select(Permission.key)
                    .join(
                        ServiceAccountPermission,
                        ServiceAccountPermission.permission_id == Permission.id,
                    )
                    .where(ServiceAccountPermission.service_account_id == service_account.id)
                )
            ).scalars()
        )
        permission_keys = permission_keys.intersection(service_account_permissions)
        service_account_name = service_account.name

    row.last_used_at = datetime.now(UTC)
    await session.commit()
    prefix = raw_key[:12]
    request.state.api_key_digest = digest
    request.state.api_key_prefix = prefix
    return Principal(
        principal_id=digest,
        principal_type="api_key",
        subject=prefix,
        issuer=None,
        email=None,
        name=service_account_name or "API Key",
        workspace_id=str(row.workspace_id),
        permission_keys=permission_keys,
    )


def generate_api_key(environment: str = "live") -> tuple[str, str, str]:
    secret = secrets.token_urlsafe(32)
    prefix = f"dp_{environment}_"
    raw = prefix + secret
    settings = get_settings()
    pepper = settings.api_key_digest_secret
    if not pepper:
        raise RuntimeError("API_KEY_DIGEST_SECRET is required")
    digest = hmac.new(
        pepper.get_secret_value().encode("utf-8"),
        raw.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return raw, digest, raw[:12]


async def require_platform_admin(
    principal: Principal = Depends(get_principal),
) -> Principal:
    allowed_subjects = frozenset(get_settings().platform_admin_subjects)
    if principal.principal_type != "user" or principal.subject not in allowed_subjects:
        raise HTTPException(status_code=403, detail="Platform administrator access required")
    return principal
