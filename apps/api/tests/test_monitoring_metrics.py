from fastapi import FastAPI
from fastapi.testclient import TestClient
from platform_api.monitoring.metrics import (
    RequestMetricsMiddleware,
    metrics_content,
    record_celery_task,
)


def test_http_metrics_use_route_templates_and_bounded_labels() -> None:
    application = FastAPI()
    application.add_middleware(RequestMetricsMiddleware)

    @application.get("/metric-test/{record_id}")
    async def read_record(record_id: str) -> dict[str, str]:
        return {"record_id": record_id}

    with TestClient(application) as client:
        assert client.get("/metric-test/record-a").status_code == 200
        assert client.get("/metric-test/record-b").status_code == 200
        assert client.get("/not-a-route/secret-value").status_code == 404

    output = metrics_content()[0].decode()
    assert 'route="/metric-test/{record_id}"' in output
    assert 'route="unmatched"' in output
    assert "record-a" not in output
    assert "record-b" not in output
    assert "secret-value" not in output


def test_worker_metrics_bound_unrecognized_task_and_state_names() -> None:
    record_celery_task(
        "platform_api.tasks.user_controlled_name",
        "user_controlled_state",
        0.1,
    )

    output = metrics_content()[0].decode()
    task_sample = next(
        line for line in output.splitlines() if line.startswith("core_celery_tasks_total{")
    )
    assert 'task="other"' in task_sample
    assert 'state="OTHER"' in task_sample
    assert "user_controlled_name" not in output
    assert "user_controlled_state" not in output
