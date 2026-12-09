from uuid import UUID

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.exceptions import ResourceNotFound
from ....database.session import get_db_session
from ....repositories.resources import ConnectorRepository
from ....schemas.resources import ConnectorResponse

router = APIRouter(prefix="/connectors", tags=["connectors"])


@router.get("")
async def list_connectors(
    request: Request, session: AsyncSession = Depends(get_db_session)
) -> dict[str, object]:
    rows = await ConnectorRepository(session).list()
    return {
        "data": [ConnectorResponse.model_validate(row).model_dump(mode="json") for row in rows],
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get("/{connector_id}")
async def get_connector(
    connector_id: UUID, request: Request, session: AsyncSession = Depends(get_db_session)
) -> dict[str, object]:
    row = await ConnectorRepository(session).get(connector_id)
    if row is None:
        raise ResourceNotFound("The requested connector was not found.")
    return {
        "data": ConnectorResponse.model_validate(row).model_dump(mode="json"),
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
