import asyncio

from .celery_app import celery_app


@celery_app.task(name="platform_api.tasks.scheduling.process_due_schedules")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def process_due_schedules_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..orchestration.scheduler import process_due_schedules

    async def run() -> dict[str, int]:
        try:
            return await process_due_schedules()
        finally:
            await dispose_engine()

    return asyncio.run(run())


@celery_app.task(name="platform_api.tasks.scheduling.publish_outbox")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def publish_outbox_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..orchestration.outbox import publish_pending_events

    async def run() -> dict[str, int]:
        try:
            return await publish_pending_events()
        finally:
            await dispose_engine()

    return asyncio.run(run())
