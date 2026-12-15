---
slug: monitoring
title: Monitoring runs and service health
description: Interpret workspace run monitoring, connector checks, logs and traces, and distinguish them from platform-operator telemetry.
category: Operations
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - monitoring
  - logs
  - metrics
  - traces
  - pipeline run
  - health
---

Core exposes workspace monitoring APIs alongside a separate set of
operator-facing platform telemetry APIs. The two sets have different access
requirements and data sources. Telemetry may be absent when its monitoring
backend is unavailable or has no recent data; absence is not evidence that a
workflow succeeded.

## Dashboard monitoring

The workspace dashboard places monitoring pages below
`/w/{workspaceSlug}/monitoring`. Sections include Overview, Services,
Pipeline health, Data operations, Alerts, Logs and Traces. Infrastructure
monitoring is a separate operator-facing surface and is not equivalent to
workspace service status.

Workspace monitoring requires `monitoring.read`. Alert acknowledgement
requires the distinct `monitoring.alerts.manage` permission. Sidebar
visibility does not grant API permission; the API checks access on each
request.

## Workspace API resources

Paths below are relative to `/api/v1`:

```text
GET  /workspaces/{workspace_id}/monitoring/summary
GET  /workspaces/{workspace_id}/monitoring/services
GET  /workspaces/{workspace_id}/monitoring/pipelines
GET  /workspaces/{workspace_id}/monitoring/logs
GET  /workspaces/{workspace_id}/monitoring/traces
GET  /workspaces/{workspace_id}/monitoring/alerts
POST /workspaces/{workspace_id}/monitoring/alerts/{alert_type}/{resource_id}/acknowledge
```

Summary and pipeline queries accept `period` values `1h`, `6h`, `24h` or
`7d` (default `24h`). Pipeline history returns at most 100 records. The
summary aggregates recorded pipeline, ingestion and processing run activity;
it is not a real-time guarantee that a worker or source endpoint is healthy.

The Services response combines workspace data-source and storage-connection
records. A connection is marked `unknown` when it has not been tested or its
last check is older than one hour. A recent check means recently checked,
not that the source will remain reachable or that an ingestion will succeed.
Run a connection test when you need a current connectivity check.

The Logs route can filter by period, severity, correlation ID and limit; the
Traces route filters by period and limit. They query the deployment's
configured log and trace backends. If a backend is unavailable, the API can
return `503`; if no entries exist for the query, the response indicates
`no_recent_entries`. Workspace failure alerts are derived from failed
pipeline, ingestion and processing runs recorded in the previous 30 days,
not from the platform alert manager. Acknowledgement records an action and
optional note; it does not rerun or repair the failed resource.

To investigate a run, start with its run identifier and inspect run state,
task details, logs and metrics. Pipeline run creation is asynchronous and
returns `202 Accepted`; continue polling the documented run resource until
it reaches a terminal state. See the [pipeline lifecycle](/docs/pipelines)
for the complete workflow.

## Operator platform telemetry

Platform-level routes are not workspace routes:

```text
GET    /api/v1/monitoring/platform/services
GET    /api/v1/monitoring/platform/infrastructure
GET    /api/v1/monitoring/platform/slo
GET    /api/v1/monitoring/platform/alerts
GET    /api/v1/monitoring/platform/silences
POST   /api/v1/monitoring/platform/alerts/{fingerprint}/acknowledge
POST   /api/v1/monitoring/platform/alerts/{fingerprint}/silence
DELETE /api/v1/monitoring/platform/silences/{silence_id}
```

These routes require the authenticated user to be in the operator-configured
platform administrator subject list. They query configured Prometheus and
Alertmanager services; backend outages are reported rather than replaced
with fabricated health data. Platform infrastructure metrics include
available Prometheus series for service status, CPU, memory, PostgreSQL,
Redis and containers.

The SLO endpoint accepts the same period values and reports the API's
configured target values alongside measured telemetry. Its current target
constants are 99.9% availability and 1-second p95 latency; measurements are
withheld when fewer than 100 requests are available. These are monitoring
calculation targets, not a contractual SLA or a promise of service
availability.

Platform alert acknowledgement and silencing change operator alert state.
Silence duration is bounded to 1–1,440 minutes (default 60); unsilencing
deletes a specific Alertmanager silence. Use these actions only under the
operator's incident procedure.

## Service health endpoints

The API also exposes:

```text
GET /health
GET /health/live
GET /health/ready
```

Readiness checks PostgreSQL, Redis, MinIO and Qdrant and may return `503`
when a dependency is unavailable. A healthy readiness result does not verify
each workspace connection, optional model provider, or a particular
pipeline's ability to complete.

## Troubleshooting

- **Run is still pending or running:** a `202` means accepted, not completed.
  Poll the run and inspect task state before retrying.
- **Service shows unknown:** run a source or storage connection test; status
  is unknown if the recorded test is missing or stale.
- **Logs or traces are empty:** verify the time range and correlation ID,
  then ask the operator whether the relevant backend is configured and
  ingesting telemetry.
- **Monitoring returns `503`:** the configured backend may be unreachable;
  include the request ID when escalating to an authorized operator.
- **Alert acknowledgement did not fix the issue:** acknowledgement records
  review only. Resolve the failing run or service separately.

## Related documentation

- [Pipeline lifecycle](/docs/pipelines)
- [Troubleshooting common workflows](/docs/troubleshooting)
- [Security and access boundaries](/docs/security)
- [API routes and reference](/docs/api-reference)
- [Deployment OpenAPI reference](/docs/api)
