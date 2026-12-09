import asyncio
from uuid import UUID

from celery import current_task

from .celery_app import celery_app


@celery_app.task(  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
    name="platform_api.tasks.orchestration.execute_pipeline_run",
    acks_late=True,
    reject_on_worker_lost=True,
)
def execute_pipeline_run_task(run_id: str) -> str:
    from ..database.engine import dispose_engine
    from ..orchestration.executor import execute_pipeline_run

    worker_id = getattr(getattr(current_task, "request", None), "hostname", None)
    if not isinstance(worker_id, str):
        worker_id = None

    async def run() -> None:
        try:
            await execute_pipeline_run(UUID(run_id), worker_id)
        finally:
            await dispose_engine()

    asyncio.run(run())
    return run_id
