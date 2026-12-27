import logging

from celery import Celery, signals
from platform_shared import configure_logging, get_settings

from ..monitoring.metrics import (
    CELERY_ACTIVE_TASKS,
    MetricsServer,
    record_celery_task,
    start_metrics_server,
)
from ..monitoring.telemetry import OtlpLogHandler, configure_celery_telemetry, flush_telemetry

settings = get_settings()
logger = logging.getLogger("platform_api.tasks.telemetry")
_metrics_server: MetricsServer | None = None
_log_handler: OtlpLogHandler | None = None
celery_app = Celery(
    "data-platform",
    broker=settings.resolved_redis_url,
    backend=settings.resolved_redis_url,
    include=[
        "platform_api.tasks.connectivity",
        "platform_api.tasks.orchestration",
        "platform_api.tasks.scheduling",
        "platform_api.tasks.notifications",
        "platform_api.tasks.vector_indexing",
        "platform_api.tasks.vector_migration",
        "platform_api.tasks.identity_deletion",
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
        "deliver-notifications": {
            "task": "platform_api.tasks.notifications.deliver_notifications",
            "schedule": 10.0,
        },
        "evaluate-notification-alert-rules": {
            "task": "platform_api.tasks.notifications.evaluate_alert_rules",
            "schedule": 30.0,
        },
        "escalate-notification-alerts": {
            "task": "platform_api.tasks.notifications.escalate_alerts",
            "schedule": 30.0,
        },
        "reconcile-vector-indexes": {
            "task": "platform_api.tasks.vector_indexing.reconcile_vector_indexes",
            "schedule": 900.0,
        },
        "reconcile-vector-model-migrations": {
            "task": "platform_api.tasks.vector_migration.reconcile_vector_model_migrations",
            "schedule": 300.0,
        },
        "delete-upstream-identities": {
            "task": "platform_api.tasks.identity_deletion.process_due",
            "schedule": 30.0,
        },
    },
)


def _initialize_observability(metrics_port: int, service_name: str) -> None:
    global _metrics_server, _log_handler
    process_settings = get_settings()
    configure_logging(
        process_settings.log_level,
        process_settings.app_env,
        service_name,
        secrets=(
            process_settings.postgres_password.get_secret_value(),
            process_settings.s3_access_key.get_secret_value(),
            process_settings.s3_secret_key.get_secret_value(),
            process_settings.database_url or "",
            process_settings.redis_url or "",
            process_settings.embedding_openai_api_key.get_secret_value()
            if process_settings.embedding_openai_api_key
            else "",
            process_settings.rag_llm_openai_api_key.get_secret_value()
            if process_settings.rag_llm_openai_api_key
            else "",
        ),
    )
    if process_settings.metrics_enabled:
        try:
            _metrics_server = start_metrics_server(
                process_settings.metrics_host,
                metrics_port,
            )
        except OSError as exc:
            logger.error("Metrics endpoint could not start (%s)", type(exc).__name__)
    try:
        _log_handler = configure_celery_telemetry(
            process_settings,
            (
                process_settings.postgres_password.get_secret_value(),
                process_settings.s3_access_key.get_secret_value(),
                process_settings.s3_secret_key.get_secret_value(),
                process_settings.database_url or "",
                process_settings.redis_url or "",
                process_settings.embedding_openai_api_key.get_secret_value()
                if process_settings.embedding_openai_api_key
                else "",
                process_settings.rag_llm_openai_api_key.get_secret_value()
                if process_settings.rag_llm_openai_api_key
                else "",
            ),
        )
    except (OSError, RuntimeError, ValueError) as exc:
        logger.error("OpenTelemetry initialization failed (%s)", type(exc).__name__)


def _shutdown_observability() -> None:
    global _metrics_server, _log_handler
    if _log_handler is not None:
        logging.getLogger().removeHandler(_log_handler)
        _log_handler.close()
        _log_handler = None
    flush_telemetry()
    if _metrics_server is not None:
        _metrics_server[0].shutdown()
        _metrics_server[0].server_close()
        _metrics_server[1].join(timeout=1)
        _metrics_server = None


# Celery's signal descriptors expose their connect method without a typed signature.
@signals.worker_init.connect  # pyright: ignore[reportUnknownMemberType]
def initialize_worker(sender: object | None = None, **kwargs: object) -> None:
    del sender, kwargs
    _initialize_observability(settings.worker_metrics_port, "data-platform-worker")


@signals.beat_init.connect  # pyright: ignore[reportUnknownMemberType]
def initialize_scheduler(sender: object | None = None, **kwargs: object) -> None:
    del sender, kwargs
    _initialize_observability(settings.scheduler_metrics_port, "data-platform-scheduler")


@signals.worker_shutdown.connect  # pyright: ignore[reportUnknownMemberType]
def shutdown_worker(sender: object | None = None, **kwargs: object) -> None:
    del sender, kwargs
    _shutdown_observability()


@signals.task_prerun.connect  # pyright: ignore[reportUnknownMemberType]
def record_task_started(sender: object | None = None, **kwargs: object) -> None:
    del sender, kwargs
    CELERY_ACTIVE_TASKS.inc()


@signals.task_postrun.connect  # pyright: ignore[reportUnknownMemberType]
def record_task_completed(
    sender: object | None = None,
    state: object = "OTHER",
    runtime: float | None = None,
    **kwargs: object,
) -> None:
    del kwargs
    CELERY_ACTIVE_TASKS.dec()
    record_celery_task(getattr(sender, "name", "other"), state, runtime)
