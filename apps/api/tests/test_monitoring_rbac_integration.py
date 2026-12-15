import asyncio
import json
import os
import time
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import Request
from httpx import ASGITransport, AsyncClient
from platform_api.api.v1.endpoints import monitoring
from platform_api.core.auth import Principal, get_principal
from platform_api.database.engine import engine
from platform_api.database.session import get_db_session
from platform_api.main import create_app
from platform_api.models.audit import AuditLog
from platform_api.models.auth import Permission, Role, RolePermission
from platform_api.models.core import User, Workspace, WorkspaceMembership
from platform_api.models.dataset import Dataset
from platform_api.models.monitoring import MonitoringAction, MonitoringIncident
from platform_api.models.notification import NotificationAlert
from platform_api.models.pipeline import Pipeline, PipelineRun, PipelineVersion
from platform_api.monitoring.backends import MonitoringBackends
from platform_api.monitoring.metrics import metrics_content
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_MONITORING_RBAC_ACCEPTANCE") == "1"
_LIVE_TELEMETRY_ENABLED = os.getenv("RUN_MONITORING_LIVE_TELEMETRY") == "1"
_LIVE_ALERTS_ENABLED = os.getenv("RUN_MONITORING_LIVE_ALERTS") == "1"
_ISSUER = "https://monitoring-acceptance.example.test"
_FINGERPRINT = "abcdef123456"


@pytest.mark.asyncio
async def test_alertmanager_sync_creates_phase11_notification_alert() -> None:
    from unittest.mock import AsyncMock, MagicMock

    session = MagicMock()
    session.scalar = AsyncMock(side_effect=[None, None])
    session.scalars = AsyncMock(
        side_effect=[
            SimpleNamespace(all=lambda: []),
            SimpleNamespace(all=lambda: []),
        ]
    )
    session.flush = AsyncMock()

    await monitoring._sync_platform_incidents(
        [
            {
                "fingerprint": _FINGERPRINT,
                "labels": {
                    "alertname": "AcceptanceAlert",
                    "severity": "warning",
                    "workspace_id": "external-workspace",
                },
                "annotations": {"summary": "Controlled acceptance alert"},
                "startsAt": datetime.now(UTC).isoformat(),
            }
        ],
        session,
    )

    alerts = [
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], NotificationAlert)
    ]
    assert len(alerts) == 1
    assert alerts[0].source == "alertmanager"
    assert alerts[0].fingerprint == _FINGERPRINT
    assert alerts[0].status == "firing"
    assert alerts[0].workspace_id is None


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_MONITORING_RBAC_ACCEPTANCE=1 to run against PostgreSQL.",
)
async def test_monitoring_workspace_and_platform_admin_acceptance(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await engine.dispose()
    async with engine.connect() as connection:
        transaction = await connection.begin()
        application = create_app()
        try:
            now = datetime.now(UTC)
            workspace_ids = {"a": uuid.uuid4(), "b": uuid.uuid4()}
            user_ids = {
                name: uuid.uuid4()
                for name in ("reader-a", "manager-a", "reader-b", "platform-admin")
            }
            subjects = {
                name: f"monitoring-{name}-{uuid.uuid4()}"
                for name in ("reader-a", "manager-a", "reader-b", "platform-admin")
            }
            role_ids = {name: uuid.uuid4() for name in ("reader-a", "manager-a", "reader-b")}
            await connection.execute(
                Workspace.__table__.insert(),
                [
                    {
                        "id": workspace_ids[key],
                        "name": f"Monitoring acceptance {key.upper()}",
                        "slug": f"monitoring-{key}-{workspace_ids[key].hex}",
                        "status": "active",
                        "settings": {},
                        "created_at": now,
                        "updated_at": now,
                    }
                    for key in ("a", "b")
                ],
            )
            await connection.execute(
                User.__table__.insert(),
                [
                    {
                        "id": user_ids[name],
                        "external_identity_id": subjects[name],
                        "identity_issuer": _ISSUER,
                        "email": f"{subjects[name]}@example.test",
                        "display_name": name,
                        "status": "active",
                        "email_verified": True,
                        "profile_metadata": {},
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in subjects
                ],
            )

            permission_ids = dict(
                (
                    await connection.execute(
                        select(Permission.key, Permission.id).where(
                            Permission.key.in_(("monitoring.read", "monitoring.alerts.manage"))
                        )
                    )
                ).all()
            )
            assert set(permission_ids) == {
                "monitoring.read",
                "monitoring.alerts.manage",
            }
            role_workspace = {
                "reader-a": workspace_ids["a"],
                "manager-a": workspace_ids["a"],
                "reader-b": workspace_ids["b"],
            }
            await connection.execute(
                Role.__table__.insert(),
                [
                    {
                        "id": role_ids[name],
                        "workspace_id": role_workspace[name],
                        "key": f"monitoring-{name}",
                        "name": name,
                        "description": "Monitoring acceptance role.",
                        "is_system_role": False,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in role_ids
                ],
            )
            await connection.execute(
                WorkspaceMembership.__table__.insert(),
                [
                    {
                        "id": uuid.uuid4(),
                        "workspace_id": role_workspace[name],
                        "user_id": user_ids[name],
                        "role": "analyst",
                        "role_id": role_ids[name],
                        "status": "active",
                        "joined_at": now,
                        "authorization_version": 1,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in role_ids
                ],
            )
            await connection.execute(
                RolePermission.__table__.insert(),
                [
                    {
                        "role_id": role_ids[name],
                        "permission_id": permission_ids[key],
                        "created_at": now,
                    }
                    for name in role_ids
                    for key in (
                        ("monitoring.read", "monitoring.alerts.manage")
                        if name == "manager-a"
                        else ("monitoring.read",)
                    )
                ],
            )

            dataset_ids = {key: uuid.uuid4() for key in ("a", "b")}
            await connection.execute(
                Dataset.__table__.insert(),
                [
                    {
                        "id": dataset_ids[key],
                        "workspace_id": workspace_ids[key],
                        "name": f"Workspace {key.upper()} dataset",
                        "description": "Monitoring acceptance fixture.",
                        "business_domain": "acceptance",
                        "catalog_tags": ["monitoring"],
                        "dataset_type": "tabular",
                        "storage_layer": "silver",
                        "schema_definition": {},
                        "classification": "internal",
                        "status": "ready",
                        "created_at": now,
                        "updated_at": now,
                    }
                    for key in ("a", "b")
                ],
            )

            pipeline_ids = {key: uuid.uuid4() for key in ("a", "b")}
            version_ids = {key: uuid.uuid4() for key in ("a", "b")}
            run_ids = {key: uuid.uuid4() for key in ("a", "b")}
            await connection.execute(
                Pipeline.__table__.insert(),
                [
                    {
                        "id": pipeline_ids[key],
                        "workspace_id": workspace_ids[key],
                        "name": f"Pipeline {key.upper()}",
                        "status": "active",
                        "created_at": now,
                        "updated_at": now,
                    }
                    for key in ("a", "b")
                ],
            )
            await connection.execute(
                PipelineVersion.__table__.insert(),
                [
                    {
                        "id": version_ids[key],
                        "workspace_id": workspace_ids[key],
                        "pipeline_id": pipeline_ids[key],
                        "version_number": 1,
                        "definition": {},
                        "configuration_hash": "0" * 64,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for key in ("a", "b")
                ],
            )
            await connection.execute(
                PipelineRun.__table__.insert(),
                [
                    {
                        "id": run_ids[key],
                        "workspace_id": workspace_ids[key],
                        "pipeline_id": pipeline_ids[key],
                        "pipeline_version_id": version_ids[key],
                        "trigger_type": "manual",
                        "execution_parameters": {},
                        "status": "failed",
                        "timeout_seconds": 300,
                        "max_attempts": 1,
                        "metadata": {},
                        "created_at": now,
                        "updated_at": now,
                    }
                    for key in ("a", "b")
                ],
            )

            principals_by_subject = {
                subject: Principal(
                    str(user_ids[name]),
                    "user",
                    subject,
                    _ISSUER,
                    f"{subject}@example.test",
                    name,
                )
                for name, subject in subjects.items()
            }
            api_key_subject = f"monitoring-api-key-{uuid.uuid4()}"
            principals_by_subject[api_key_subject] = Principal(
                "key-id", "api_key", api_key_subject, None, None, None
            )

            async def principal_override(request: Request) -> Principal:
                principal = principals_by_subject.get(request.headers.get("X-Test-Subject", ""))
                if principal is None:
                    raise AssertionError("A known acceptance-test subject is required.")
                return principal

            async def session_override() -> AsyncIterator[AsyncSession]:
                async with AsyncSession(
                    bind=connection,
                    expire_on_commit=False,
                    join_transaction_mode="create_savepoint",
                ) as session:
                    yield session

            class StubMonitoringBackends:
                def __init__(self, _settings: object) -> None:
                    self.active_alerts = [
                        {
                            "fingerprint": _FINGERPRINT,
                            "labels": {
                                "alertname": "AcceptanceAlert",
                                "severity": "warning",
                                "service": "api",
                            },
                            "annotations": {"summary": "Controlled acceptance alert"},
                            "startsAt": now.isoformat(),
                        }
                    ]
                    self.silences: dict[str, dict[str, object]] = {}

                async def prometheus_query(self, _query: str) -> list[dict[str, object]]:
                    return [
                        {
                            "metric": {"job": "api", "instance": "api:9100"},
                            "value": [str(now.timestamp()), "1"],
                        }
                    ]

                async def alertmanager_alerts(
                    self,
                ) -> list[dict[str, object]]:
                    return self.active_alerts

                async def alertmanager_silences(
                    self,
                ) -> list[dict[str, object]]:
                    return list(self.silences.values())

                async def create_silence(self, payload: dict[str, object]) -> str:
                    silence_id = "ab12cd34"
                    self.silences[silence_id] = {
                        "id": silence_id,
                        "status": {"state": "active"},
                        **payload,
                    }
                    return silence_id

                async def delete_silence(self, silence_id: str) -> None:
                    self.silences.pop(silence_id, None)

            backend = StubMonitoringBackends(SimpleNamespace())
            monkeypatch.setattr(monitoring, "MonitoringBackends", lambda _settings: backend)
            monkeypatch.setattr(
                "platform_api.core.auth.get_settings",
                lambda: SimpleNamespace(platform_admin_subjects=[subjects["platform-admin"]]),
            )
            application.dependency_overrides[get_principal] = principal_override
            application.dependency_overrides[get_db_session] = session_override
            async with AsyncClient(
                transport=ASGITransport(app=application),
                base_url="http://monitoring-acceptance",
            ) as client:
                headers = {name: {"X-Test-Subject": subjects[name]} for name in subjects}
                headers["api-key"] = {"X-Test-Subject": api_key_subject}

                summary_a = await client.get(
                    f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/summary",
                    headers=headers["reader-a"],
                )
                summary_b = await client.get(
                    f"/api/v1/workspaces/{workspace_ids['b']}/monitoring/summary",
                    headers=headers["reader-b"],
                )
                assert summary_a.status_code == summary_b.status_code == 200
                assert summary_a.json()["data"]["catalog"]["datasets"] == 1
                assert summary_b.json()["data"]["catalog"]["datasets"] == 1
                assert (
                    await client.get(
                        f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/summary",
                        headers=headers["reader-b"],
                    )
                ).status_code == 403

                alerts_a = await client.get(
                    f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/alerts",
                    headers=headers["reader-a"],
                )
                alerts_b = await client.get(
                    f"/api/v1/workspaces/{workspace_ids['b']}/monitoring/alerts",
                    headers=headers["reader-b"],
                )
                assert [alert["resource_id"] for alert in alerts_a.json()["data"]] == [
                    str(run_ids["a"])
                ]
                assert [alert["resource_id"] for alert in alerts_b.json()["data"]] == [
                    str(run_ids["b"])
                ]

                acknowledge_path = (
                    f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/alerts/"
                    f"pipeline_run/{run_ids['a']}/acknowledge"
                )
                denied_acknowledgement = await client.post(
                    acknowledge_path,
                    headers=headers["reader-a"],
                    json={"note": "Must not be allowed."},
                )
                assert denied_acknowledgement.status_code == 403
                acknowledged = await client.post(
                    acknowledge_path,
                    headers=headers["manager-a"],
                    json={"note": "Reviewed in acceptance workflow."},
                )
                assert acknowledged.status_code == 200
                assert acknowledged.json()["data"]["action"] == "acknowledged"
                updated_alerts = await client.get(
                    f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/alerts",
                    headers=headers["reader-a"],
                )
                assert updated_alerts.json()["data"][0]["acknowledged"] is True
                assert (
                    await client.post(
                        f"/api/v1/workspaces/{workspace_ids['a']}/monitoring/alerts/"
                        f"pipeline_run/{run_ids['b']}/acknowledge",
                        headers=headers["manager-a"],
                        json={},
                    )
                ).status_code == 404

                admin_services = await client.get(
                    "/api/v1/monitoring/platform/services",
                    headers=headers["platform-admin"],
                )
                assert admin_services.status_code == 200
                assert admin_services.json()["data"]["services"][0]["state"] == "up"
                for forbidden_headers in (headers["reader-a"], headers["api-key"]):
                    denied_services = await client.get(
                        "/api/v1/monitoring/platform/services",
                        headers=forbidden_headers,
                    )
                    assert denied_services.status_code == 403

                alert_path = f"/api/v1/monitoring/platform/alerts/{_FINGERPRINT}"
                active_alerts = await client.get(
                    "/api/v1/monitoring/platform/alerts",
                    headers=headers["platform-admin"],
                )
                assert active_alerts.status_code == 200
                assert len(active_alerts.json()["data"]["active"]) == 1
                platform_ack = await client.post(
                    f"{alert_path}/acknowledge",
                    headers=headers["platform-admin"],
                    json={"note": "Acknowledged for acceptance."},
                )
                assert platform_ack.status_code == 200
                silenced = await client.post(
                    f"{alert_path}/silence",
                    headers=headers["platform-admin"],
                    json={"note": "Controlled silence.", "duration_minutes": 15},
                )
                assert silenced.status_code == 200
                silence_id = silenced.json()["data"]["silence_id"]
                assert silence_id in {
                    item["id"]
                    for item in (
                        await client.get(
                            "/api/v1/monitoring/platform/silences",
                            headers=headers["platform-admin"],
                        )
                    ).json()["data"]
                }
                unsilenced = await client.delete(
                    f"/api/v1/monitoring/platform/silences/{silence_id}",
                    headers=headers["platform-admin"],
                )
                assert unsilenced.status_code == 200
                assert unsilenced.json()["data"]["action"] == "unsilenced"

                backend.active_alerts = []
                resolved = await client.get(
                    "/api/v1/monitoring/platform/alerts",
                    headers=headers["platform-admin"],
                )
                assert resolved.status_code == 200
                assert resolved.json()["data"]["active"] == []
                assert resolved.json()["data"]["history"][0]["status"] == "resolved"

                if _LIVE_TELEMETRY_ENABLED or _LIVE_ALERTS_ENABLED:
                    live_settings = SimpleNamespace(
                        prometheus_url=os.getenv("PHASE10_PROMETHEUS_URL"),
                        loki_url=os.getenv("PHASE10_LOKI_URL"),
                        tempo_url=os.getenv("PHASE10_TEMPO_URL"),
                        alertmanager_url=os.getenv("PHASE10_ALERTMANAGER_URL"),
                    )
                    monkeypatch.setattr(monitoring, "MonitoringBackends", MonitoringBackends)
                    monkeypatch.setattr(monitoring, "get_settings", lambda: live_settings)

                if _LIVE_TELEMETRY_ENABLED:
                    collector_url = os.environ["PHASE10_OTEL_HTTP_URL"].rstrip("/")
                    trace_ids = {key: uuid.uuid4().hex for key in ("a", "b")}
                    timestamp_ns = time.time_ns()
                    async with AsyncClient(timeout=10) as telemetry_client:
                        for key in ("a", "b"):
                            workspace_id = str(workspace_ids[key])
                            correlation_id = f"monitoring-acceptance-{key}"
                            log_payload: dict[str, object] = {
                                "resourceLogs": [
                                    {
                                        "resource": {
                                            "attributes": [
                                                {
                                                    "key": "service.name",
                                                    "value": {"stringValue": "data-platform-api"},
                                                }
                                            ]
                                        },
                                        "scopeLogs": [
                                            {
                                                "scope": {"name": "phase10-live-acceptance"},
                                                "logRecords": [
                                                    {
                                                        "timeUnixNano": str(timestamp_ns),
                                                        "severityText": "INFO",
                                                        "severityNumber": 9,
                                                        "body": {
                                                            "stringValue": json.dumps(
                                                                {
                                                                    "level": "INFO",
                                                                    "workspace_id": workspace_id,
                                                                    "correlation_id": (
                                                                        correlation_id
                                                                    ),
                                                                    "message": f"synthetic {key}",
                                                                }
                                                            )
                                                        },
                                                        "attributes": [
                                                            {
                                                                "key": "workspace_id",
                                                                "value": {
                                                                    "stringValue": workspace_id
                                                                },
                                                            },
                                                            {
                                                                "key": "correlation_id",
                                                                "value": {
                                                                    "stringValue": correlation_id
                                                                },
                                                            },
                                                        ],
                                                    }
                                                ],
                                            }
                                        ],
                                    }
                                ]
                            }
                            trace_payload: dict[str, object] = {
                                "resourceSpans": [
                                    {
                                        "resource": {
                                            "attributes": [
                                                {
                                                    "key": "service.name",
                                                    "value": {"stringValue": "data-platform-api"},
                                                }
                                            ]
                                        },
                                        "scopeSpans": [
                                            {
                                                "scope": {"name": "phase10-live-acceptance"},
                                                "spans": [
                                                    {
                                                        "traceId": trace_ids[key],
                                                        "spanId": uuid.uuid4().hex[:16],
                                                        "name": f"monitoring.acceptance.{key}",
                                                        "kind": 1,
                                                        "startTimeUnixNano": str(
                                                            timestamp_ns - 1_000_000
                                                        ),
                                                        "endTimeUnixNano": str(timestamp_ns),
                                                        "attributes": [
                                                            {
                                                                "key": "workspace_id",
                                                                "value": {
                                                                    "stringValue": workspace_id
                                                                },
                                                            }
                                                        ],
                                                    }
                                                ],
                                            }
                                        ],
                                    }
                                ]
                            }
                            for signal, payload in (
                                ("logs", log_payload),
                                ("traces", trace_payload),
                            ):
                                response = await telemetry_client.post(
                                    f"{collector_url}/v1/{signal}",
                                    json=payload,
                                )
                                response.raise_for_status()

                    live_logs: dict[str, list[dict[str, object]]] = {}
                    live_traces: dict[str, list[dict[str, object]]] = {}
                    for _attempt in range(30):
                        for key in ("a", "b"):
                            log_response = await client.get(
                                f"/api/v1/workspaces/{workspace_ids[key]}/monitoring/logs",
                                headers=headers[f"reader-{key}"],
                            )
                            trace_response = await client.get(
                                f"/api/v1/workspaces/{workspace_ids[key]}/monitoring/traces",
                                headers=headers[f"reader-{key}"],
                                params={"period": "1h"},
                            )
                            assert log_response.status_code == trace_response.status_code == 200
                            live_logs[key] = cast(
                                list[dict[str, object]],
                                log_response.json()["data"],
                            )
                            live_traces[key] = cast(
                                list[dict[str, object]],
                                trace_response.json()["data"],
                            )
                        if all(
                            any(
                                trace.get("traceID") == trace_ids[key] for trace in live_traces[key]
                            )
                            for key in ("a", "b")
                        ):
                            break
                        await asyncio.sleep(2)

                    for key, other_key in (("a", "b"), ("b", "a")):
                        own_workspace_id = str(workspace_ids[key])
                        other_workspace_id = str(workspace_ids[other_key])
                        assert any(
                            own_workspace_id in str(log.get("line", "")) for log in live_logs[key]
                        )
                        assert all(
                            other_workspace_id not in str(log.get("line", ""))
                            for log in live_logs[key]
                        )
                        assert any(
                            trace.get("traceID") == trace_ids[key] for trace in live_traces[key]
                        )
                        assert all(
                            trace.get("traceID") != trace_ids[other_key]
                            for trace in live_traces[key]
                        )

                if _LIVE_ALERTS_ENABLED:
                    live_services = await client.get(
                        "/api/v1/monitoring/platform/services",
                        headers=headers["platform-admin"],
                    )
                    assert live_services.status_code == 200
                    service_rows = live_services.json()["data"]["services"]
                    assert any(
                        service["name"] == "api" and service["state"] == "up"
                        for service in service_rows
                    ), service_rows
                    live_infrastructure = await client.get(
                        "/api/v1/monitoring/platform/infrastructure",
                        headers=headers["platform-admin"],
                    )
                    assert live_infrastructure.status_code == 200
                    assert live_infrastructure.json()["data"]["telemetry_state"] == "available"
                    live_slo = await client.get(
                        "/api/v1/monitoring/platform/slo",
                        headers=headers["platform-admin"],
                    )
                    assert live_slo.status_code == 200
                    slo_data = live_slo.json()["data"]
                    assert slo_data["telemetry_state"] == "measured"
                    assert slo_data["request_count"] >= 100
                    assert slo_data["availability"]["measured"] is not None
                    assert slo_data["availability"]["error_budget_consumed_percent"] is not None
                    assert slo_data["latency_p95"]["measured_seconds"] is not None

                    live_alert_response = await client.get(
                        "/api/v1/monitoring/platform/alerts",
                        headers=headers["platform-admin"],
                    )
                    assert live_alert_response.status_code == 200
                    redis_alerts = [
                        alert
                        for alert in live_alert_response.json()["data"]["active"]
                        if alert["alert_name"] == "CoreRedisUnavailable"
                    ]
                    assert len(redis_alerts) == 1
                    fingerprint = redis_alerts[0]["fingerprint"]
                    live_acknowledgement = await client.post(
                        f"/api/v1/monitoring/platform/alerts/{fingerprint}/acknowledge",
                        headers=headers["platform-admin"],
                        json={"note": "Acknowledged during live recovery acceptance."},
                    )
                    assert live_acknowledgement.status_code == 200
                    live_silence = await client.post(
                        f"/api/v1/monitoring/platform/alerts/{fingerprint}/silence",
                        headers=headers["platform-admin"],
                        json={
                            "note": "Controlled live acceptance silence.",
                            "duration_minutes": 15,
                        },
                    )
                    assert live_silence.status_code == 200
                    silence_id = live_silence.json()["data"]["silence_id"]
                    active_silences = await client.get(
                        "/api/v1/monitoring/platform/silences",
                        headers=headers["platform-admin"],
                    )
                    assert active_silences.status_code == 200
                    assert silence_id in {item["id"] for item in active_silences.json()["data"]}
                    live_unsilence = await client.delete(
                        f"/api/v1/monitoring/platform/silences/{silence_id}",
                        headers=headers["platform-admin"],
                    )
                    assert live_unsilence.status_code == 200
                    assert live_unsilence.json()["data"]["action"] == "unsilenced"

            actions = (
                await connection.execute(
                    select(MonitoringAction.action, MonitoringAction.workspace_id)
                )
            ).all()
            assert ("acknowledged", workspace_ids["a"]) in actions
            assert ("acknowledged", None) in actions
            assert ("silenced", None) in actions
            assert ("unsilenced", None) in actions
            audit_action = await connection.scalar(
                select(AuditLog.action).where(
                    AuditLog.workspace_id == workspace_ids["a"],
                    AuditLog.action == "monitoring.alert.acknowledged",
                )
            )
            assert audit_action == "monitoring.alert.acknowledged"
            resolved_status = await connection.scalar(
                select(MonitoringIncident.status).where(
                    MonitoringIncident.source == "alertmanager",
                    MonitoringIncident.fingerprint == _FINGERPRINT,
                )
            )
            assert resolved_status == "resolved"
            metrics_output = metrics_content()[0].decode()
            assert all(
                str(workspace_id) not in metrics_output for workspace_id in workspace_ids.values()
            )
        finally:
            application.dependency_overrides.clear()
            await transaction.rollback()
    await engine.dispose()
