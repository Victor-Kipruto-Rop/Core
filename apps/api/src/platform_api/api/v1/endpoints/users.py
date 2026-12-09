from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.auth import Principal, get_principal
from ....database.session import get_db_session
from ....models.core import User

router = APIRouter(prefix="/users", tags=["users"])


class UserUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=255)


@router.get("/me")
async def get_user(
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
        return {"data": None, "meta": {}}
    return {
        "data": {
            "id": str(user.id),
            "email": user.email,
            "email_verified": user.email_verified,
            "display_name": user.display_name,
            "status": user.status,
        },
        "meta": {},
    }


@router.patch("/me")
async def update_user(
    payload: UserUpdate,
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
        return {"data": None, "meta": {}}
    if payload.display_name is not None:
        user.display_name = payload.display_name
    await session.commit()
    await session.refresh(user)
    return {
        "data": {"id": str(user.id), "display_name": user.display_name},
        "meta": {},
    }
