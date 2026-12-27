"""Run durable upstream identity deletion jobs."""

import asyncio

from .celery_app import celery_app


@celery_app.task(name="platform_api.tasks.identity_deletion.process_due")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def process_identity_deletions_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..identity.deletion import process_due_identity_deletions

    async def run() -> dict[str, int]:
        try:
            return await process_due_identity_deletions()
        finally:
            await dispose_engine()

    return asyncio.run(run())
