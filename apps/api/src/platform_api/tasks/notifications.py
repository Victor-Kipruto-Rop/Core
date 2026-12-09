import asyncio

from .celery_app import celery_app


@celery_app.task(name="platform_api.tasks.notifications.deliver_notifications")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def deliver_notifications_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..notifications.worker import process_pending_deliveries

    async def run() -> dict[str, int]:
        try:
            return await process_pending_deliveries()
        finally:
            await dispose_engine()

    return asyncio.run(run())
