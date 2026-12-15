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


@celery_app.task(name="platform_api.tasks.notifications.evaluate_alert_rules")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def evaluate_alert_rules_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..notifications.alert_rules import process_due_alert_rules

    async def run() -> dict[str, int]:
        try:
            return await process_due_alert_rules()
        finally:
            await dispose_engine()

    return asyncio.run(run())


@celery_app.task(name="platform_api.tasks.notifications.escalate_alerts")  # pyright: ignore[reportUnknownMemberType,reportUntypedFunctionDecorator]
def escalate_alerts_task() -> dict[str, int]:
    from ..database.engine import dispose_engine
    from ..notifications.escalation import process_due_escalations

    async def run() -> dict[str, int]:
        try:
            return await process_due_escalations()
        finally:
            await dispose_engine()

    return asyncio.run(run())
