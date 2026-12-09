from celery import Celery
from platform_shared import get_settings

settings = get_settings()
celery_app = Celery(
    "data-platform",
    broker=settings.resolved_redis_url,
    backend=settings.resolved_redis_url,
    include=[
        "platform_api.tasks.connectivity",
        "platform_api.tasks.orchestration",
        "platform_api.tasks.scheduling",
    ],
)
celery_app.conf.update(  # pyright: ignore[reportUnknownMemberType]
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    task_time_limit=300,
    task_soft_time_limit=240,
    beat_schedule={
        "process-due-pipeline-schedules": {
            "task": "platform_api.tasks.scheduling.process_due_schedules",
            "schedule": 30.0,
        },
        "publish-pipeline-outbox": {
            "task": "platform_api.tasks.scheduling.publish_outbox",
            "schedule": 10.0,
        },
    },
)
