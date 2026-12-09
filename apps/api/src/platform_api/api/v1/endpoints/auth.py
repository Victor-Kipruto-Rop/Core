from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import Principal, get_principal
from ....database.session import get_db_session
from ....models.core import User

router = APIRouter(prefix="/auth", tags=["authentication"])


@router.get("/me")
async def auth_me(
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    user = await session.scalar(
        select(User).where(
            User.external_identity_id == principal.subject,
            User.identity_issuer == principal.issuer,
        )
    )
    if user is None:
        user = User(
            external_identity_id=principal.subject,
            identity_issuer=principal.issuer,
            email=(principal.email or f"{principal.subject}@local.invalid").strip().lower(),
            email_verified=principal.email_verified,
            display_name=principal.name or "Platform User",
            status="active",
            last_login_at=datetime.now(UTC),
        )
        session.add(user)
    else:
        if user.disabled_at is not None or user.status != "active":
            raise HTTPException(status_code=403, detail="Account is disabled")
        user.last_login_at = datetime.now(UTC)
        user.email_verified = principal.email_verified
        if principal.email:
            email = principal.email.strip().lower()
            if email != user.email:
                existing_user = await session.scalar(
                    select(User.id).where(
                        func.lower(User.email) == email,
                        User.id != user.id,
                    )
                )
                if existing_user is not None:
                    raise HTTPException(
                        status_code=409,
                        detail="Email address is already associated with another account",
                    )
                user.email = email
    await session.commit()
    await session.refresh(user)
    return {
        "data": {
            "id": str(user.id),
            "external_identity_id": user.external_identity_id,
            "email": user.email,
            "email_verified": user.email_verified,
            "display_name": user.display_name,
            "status": user.status,
        },
        "meta": {},
    }


@router.get("/session")
async def auth_session(
    principal: Principal = Depends(get_principal),
) -> dict[str, object]:
    return {
        "data": {
            "authenticated": True,
            "principal_id": principal.principal_id,
            "principal_type": principal.principal_type,
        },
        "meta": {},
    }


@router.post("/logout")
async def auth_logout(
    request: Request,
    principal: Principal = Depends(get_principal),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    return {"data": {"logged_out": True}, "meta": {}}
