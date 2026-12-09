"""Dedicated Dagster step worker, separate from Core run dispatch tasks."""

# Dagster Celery 0.27.16 does not type its app and task factory exports.
# Keep that untyped integration confined to this module.
# pyright: reportUnknownVariableType=false

from dagster_celery.make_app import make_app
from dagster_celery.tasks import create_execute_job_task, create_resume_job_task, create_task
from platform_shared import get_settings

settings = get_settings()
if settings.orchestration_execution_mode != "distributed":
    raise RuntimeError("Dagster step workers require distributed orchestration mode")

app = make_app(
    {
        "broker": settings.resolved_redis_url,
        "backend": settings.resolved_redis_url,
        "config_source": {
            "worker_prefetch_multiplier": 1,
            "task_acks_late": True,
            "task_reject_on_worker_lost": True,
        },
    }
)
create_task(app)
create_execute_job_task(app)
create_resume_job_task(app)
