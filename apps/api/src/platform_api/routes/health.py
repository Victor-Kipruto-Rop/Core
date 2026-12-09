import asyncio
from datetime import UTC, datetime

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from platform_schemas import DependencyStatus, HealthResponse, ReadinessResponse
from platform_shared import get_settings

from ..health import check_minio, check_postgres, check_qdrant, check_redis

router = APIRouter()


@router.get("/health", response_model=HealthResponse, tags=["health"])
async def health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="healthy",
        service=settings.app_name,
        environment=settings.app_env,
        timestamp=datetime.now(UTC).isoformat(),
    )


@router.get("/health/live", response_model=HealthResponse, tags=["health"])
async def liveness() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="alive",
        service=settings.app_name,
        environment=settings.app_env,
        timestamp=datetime.now(UTC).isoformat(),
    )


@router.get(
    "/health/ready",
    response_model=ReadinessResponse,
    responses={503: {"model": ReadinessResponse}},
    tags=["health"],
)
async def readiness() -> ReadinessResponse | JSONResponse:
    results = await asyncio.gather(
        check_postgres(),
        check_redis(),
        check_minio(),
        check_qdrant(),
    )
    ready = all(result.healthy for result in results)
    response = ReadinessResponse(
        status="ready" if ready else "degraded",
        dependencies=[
            DependencyStatus(
                name=result.name,
                status=result.status,
                detail=result.detail,
            )
            for result in results
        ],
    )
    if not ready:
        return JSONResponse(status_code=503, content=response.model_dump())
    return response
