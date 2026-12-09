import asyncio
from typing import Any

from ..health import check_minio, check_postgres, check_qdrant, check_redis
from .celery_app import celery_app


@celery_app.task(bind=True, max_retries=3, autoretry_for=(OSError,), retry_backoff=True)  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def connectivity_diagnostic(self: Any) -> dict[str, object]:
    async def run() -> dict[str, object]:
        postgres, redis, minio, qdrant = await asyncio.gather(
            check_postgres(),
            check_redis(),
            check_minio(),
            check_qdrant(),
        )
        return {
            "dependencies": [
                {"name": item.name, "status": item.status, "detail": item.detail}
                for item in (postgres, redis, minio, qdrant)
            ]
        }

    return asyncio.run(run())
