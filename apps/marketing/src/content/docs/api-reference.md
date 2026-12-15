---
slug: api-reference
title: API routes and reference
description: An audited map of the current Core API v1 routes, security behavior, asynchronous operations, and deployment OpenAPI contract.
category: Developers
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - REST API
  - OpenAPI
  - FastAPI
  - endpoints
  - routes
  - authentication
  - request ID
---

This guide maps route families currently registered by the Core API and
explains how to use the deployment-specific contract. It is an orientation,
not a generated list of every method, field, response, permission or feature
flag. The OpenAPI schema served by the API release you use is authoritative.

## API version and generated schema

Domain routes are registered below `/api/v1`. The FastAPI service exposes the
generated schema at `/openapi.json` and Swagger UI at `/docs`. The schema is
generated from the running application, so it reflects the request and
response models and routes for that deployment.

The public documentation portal links to a deployment API reference only when
its operator configures a public URL. Otherwise, ask your Core operator for
the authorized API origin and schema URL. Do not copy a production API origin
from an unrelated environment.

The health routes are not under `/api/v1`:

- `GET /health` reports the API's basic health status.
- `GET /health/live` reports whether the process is live.
- `GET /health/ready` reports dependency readiness and may return `503` when
  PostgreSQL, Redis, MinIO or Qdrant is unavailable.

The version endpoint is `GET /api/v1/version`. In production, it is covered
by the API authentication middleware like other `/api/v1` routes. Health and
version responses report service state; they do not prove that a particular
connector, model provider or workspace operation is available.

## Authentication and authorization

In production, `/api/v1` routes other than `/api/v1/auth/...` and the
documented public status GET routes require an `Authorization` header or an
`X-API-Key` header at the API boundary. Bearer-token authentication is
available when the deployment's identity provider is configured. Supplying a
credential only passes this first check: the route may also require workspace
membership and a specific permission. Workspace IDs in a path do not grant
access to that workspace.

Authentication routes include:

- `GET /api/v1/auth/me` and `GET /api/v1/auth/session` for the current
  authenticated context.
- `POST /api/v1/auth/provision` for the configured identity-provisioning
  workflow.
- `POST /api/v1/auth/logout` to end the application session.
- `GET /api/v1/users/me` and `PATCH /api/v1/users/me` for the current user's
  profile.

The authentication routes do not implement a public username/password
endpoint. Sign-in is handled by the identity provider enabled for the
deployment.

Workspace and route-level permissions apply even to authenticated API keys.
Some mutation permissions are further controlled by deployment settings. In
production, when the administrative API setting is disabled, mutating
`/api/v1` requests can return `403` with code `ADMIN_API_DISABLED`. Do not
repeatedly retry a request rejected by that guard; contact the operator.

The API's configured CORS policy currently permits browser cross-origin
`GET`, `HEAD` and `OPTIONS` requests, not cross-origin mutation methods. Use
the deployment's approved same-origin dashboard flow or an authorized
server-side client rather than placing an API credential in browser code.

## Route map

Every path below is relative to `/api/v1` unless it begins with `/health`.
Use the deployment's schema to confirm the exact method, body, status code,
pagination parameters, permission and response shape.

### Workspaces, identity and membership

- `GET` and `POST /workspaces` list and create workspaces; `GET` and `PATCH
  /workspaces/{workspace_id}` retrieve and update a workspace.
- `GET /workspaces/{workspace_id}/context` and `/summary` return workspace
  context and summary resources.
- Onboarding operations include `GET /workspaces/{workspace_id}/onboarding`,
  `PUT .../onboarding/preferences`, `POST .../onboarding/steps`,
  `GET .../onboarding/readiness` and `POST .../onboarding/complete`.
- Membership routes include `GET /workspaces/{workspace_id}/members`,
  `PATCH` and `DELETE .../members/{membership_id}`, and list/create/delete
  operations for `/workspaces/{workspace_id}/invitations`. Invitation
  acceptance routes use the `/invitations` route group.
- Workspace security routes expose roles, permissions, API keys, service
  accounts and credentials below `/workspaces/{workspace_id}`. Audit events
  are listed below `/workspaces/{workspace_id}/audit-logs`.

These are protected operations, not public signup endpoints. See
[Authentication and authorization](#authentication-and-authorization) for
authentication and workspace scope, and the
[dashboard guide](/docs/dashboard-guide) for the workspace console and planned
administration pages.

### Connectors and data sources

- `GET /connectors` and `GET /connectors/{connector_id}` read the connector
  registry and one connector definition. Registry metadata describes
  implemented code; it does not provision external accounts or credentials.
- `GET` and `POST /workspaces/{workspace_id}/data-sources` list and create
  configured sources. Source detail supports `GET`, `PATCH` and `DELETE`.
- Connector operations include `POST .../{source_id}/test`,
  `POST .../{source_id}/discover`, `GET .../{source_id}/preview` and
  `POST .../{source_id}/sync`.
- Source runs, batches, checkpoints and files are nested below
  `/workspaces/{workspace_id}/data-sources/{source_id}`. Supported run
  operations include detail, retry and cancellation. The inbound webhook
  operation is a separate signed `POST .../{source_id}/webhook`.

Connector settings and operations vary by connector. Use the connector
metadata and generated schema rather than assuming that all sources support
the same discovery, preview or sync behavior. See the detailed
[source connector reference](/docs/data-sources/connectors).

### Pipelines, schedules, triggers and runs

- `GET` and `POST /workspaces/{workspace_id}/pipelines` list and create
  pipelines. `GET /workspaces/{workspace_id}/pipeline-templates` lists
  templates; a separate route creates a pipeline from a template.
- Draft read/write, validation, publish, version history and comparison,
  pause, resume, archive, restore and duplicate operations are nested below
  `/workspaces/{workspace_id}/pipelines/{pipeline_id}`.
- Schedule and event-subscription routes are scoped to a workspace pipeline.
  Their presence in the API does not mean that a dashboard page is available.
- `POST /workspaces/{workspace_id}/pipelines/{pipeline_id}/run` returns
  `202 Accepted`. Inspect `/workspaces/{workspace_id}/pipeline-runs/{run_id}`,
  then its `/tasks`, `/logs` and `/metrics` resources to determine what
  happened.
- Pipeline-run cancellation, retry, replay and dead-letter resources are
  available according to operation, run state and caller permission.

The [pipeline lifecycle guide](/docs/pipelines) contains the end-to-end
workflow and route paths. The [dashboard guide](/docs/dashboard-guide#build-and-run-a-pipeline)
maps those API resources to the pipeline and run screens.

An accepted run is not a successful run. Execution depends on the configured
workers, source access and external services. Check task and run state before
using downstream output.

### Processing, datasets, catalog and storage

- `POST /workspaces/{workspace_id}/processing/runs` creates a bounded
  processing run; `GET` lists runs and
  `GET .../runs/{run_id}/quarantine` reads its quarantine output. The
  [processing guide](/docs/processing) documents the implemented request and
  transformation contract.
- `GET /workspaces/{workspace_id}/datasets` lists datasets. Dataset detail,
  catalog update, versions and lineage are nested under
  `/workspaces/{workspace_id}/datasets/{dataset_id}`.
- Field classifications use `GET` and `PUT
  /workspaces/{workspace_id}/datasets/{dataset_id}/classifications`.
  Workspace glossary terms use `GET`, `POST`, `PATCH` and `DELETE` under
  `/workspaces/{workspace_id}/glossary-terms`.
- Storage connection resources are under
  `/workspaces/{workspace_id}/storage/connections`. The
  `/workspaces/{workspace_id}/storage` group includes overview, objects,
  direct and multipart uploads, bounded download operations, retention
  policies, legal holds, reconciliation and export routes.

See [catalog and lineage](/docs/catalog),
[storage and datasets](/docs/storage) and the
[dashboard page and API map](/docs/dashboard-guide#workspace-page-and-api-map)
for the product workflows that use these operations.

Storage operations depend on a configured provider, workspace permissions,
credentials and applicable upload limits. A connection record can exist
before its live provider check succeeds.

### Knowledge bases, retrieval and playground

- `/workspaces/{workspace_id}/knowledge-bases` supports knowledge-base
  create, list, detail, update and delete operations. Nested resources cover
  documents, indexing jobs, usage, index statistics, quotas, snapshots,
  restore, document chunks, grants and search.
- `POST .../knowledge-bases/{kb_id}/index` and model-migration operations can
  return asynchronous acceptance responses. Job retry and cancellation are
  state-dependent.
- `/workspaces/{workspace_id}/rag/retrieve` performs retrieval;
  `/analytical-query` runs the configured analytical query workflow.
- `/workspaces/{workspace_id}/rag/conversations` and its turn resources
  provide conversation operations, including a streaming turn endpoint.
- `/workspaces/{workspace_id}/rag/prompt-templates`,
  `/evaluation-sets`, `/models` and `/model-comparisons` expose playground
  resources.

These routes depend on configured database, embedding, vector and model
services. External providers may require explicit authorization. Do not assume
that a route can access a hosted model just because it is present in OpenAPI.
See [Retrieval and knowledge bases](/docs/rag) for indexing prerequisites,
source evidence and access-boundary guidance.

### Monitoring and notifications

- `/workspaces/{workspace_id}/monitoring/summary`, `/services`, `/pipelines`,
  `/logs`, `/traces` and `/alerts` expose workspace monitoring data.
- `/monitoring/platform/services`, `/infrastructure`, `/slo`, `/alerts` and
  `/silences` are platform-level operations and may require elevated
  authorization.
- `/workspaces/{workspace_id}/notifications` provides the inbox, unread count,
  stream and read/archive operations.
- `/workspaces/{workspace_id}/notification-channels`,
  `/notification-preferences` and `/notification-deliveries` manage configured
  channels and delivery records.
- `/workspaces/{workspace_id}/notification-alert-rules`,
  `/notification-alerts` and `/notification-escalation-policies` manage alert
  rules, alert state and escalation policies.

Configured workers and delivery providers are required for background
evaluation, escalation and external notification delivery.
See [Monitoring runs and service health](/docs/monitoring) for run
investigation, health semantics and operator-only telemetry boundaries.

### Public documentation feedback

The public Core API also accepts anonymous documentation feedback:

```text
POST /public/docs/feedback
```

The endpoint is outside `/api/v1`, so it does not require an API credential.
It validates the page slug/version, helpful vote, known improvement reasons
and optional details, then stores the submission in the Core database. It
does not store a user identity or client IP address. Submissions are
rate-limited to 120 per minute per API deployment; excess requests return
`429`. Details are limited to 2,000 characters. Do not include API keys,
tokens or other sensitive values.

The marketing site sends feedback through its same-origin
`POST /api/docs-feedback` route, which forwards to the configured Core API
origin on the server. If the deployment has not configured `API_BASE_URL` or
the Core API/migration is unavailable, the page displays an error instead of
claiming the feedback was saved.

### Public system status

The following read-only routes are unauthenticated in production and return
only sanitized public status data:

- `GET /status` and `GET /status/summary` return the status summary. The
  optional `period` is `24h`, `7d` or `30d`.
- The summary includes the public service catalog. Only Core API has live
  monitoring; services without configured telemetry are returned as unknown.
- `GET /status/services/core-api/uptime` returns recorded daily API
  availability. The optional `period` is `7d`, `30d` or `90d`.

The feed currently monitors only the Core API through Prometheus. Missing or
stale metrics are not reported as operational, and partial coverage does not
establish full platform health. Public website, dashboard, authentication and
data-operation probes, incident and maintenance publishing, and subscriptions
are not connected. These routes are the only unauthenticated status reads;
other `/api/v1` routes retain their normal production authentication
requirements. The marketing status page calls them through a server-side
same-origin proxy.

## Making an authorized request

Set the API origin and a credential in your local shell or secret manager.
Keep credentials out of source control, URLs, frontend bundles, shared
terminal transcripts and support reports. This example only lists registered
connector types and assumes the deployment accepts a bearer token:

```sh
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${CORE_API_TOKEN}" \
  -H "Accept: application/json" \
  "${CORE_API_BASE_URL}/api/v1/connectors"
```

`CORE_API_BASE_URL` is the authorized API origin, without a trailing path
prefix. Use a workspace-scoped route only after confirming that your
credential has access to that workspace. If your operator issued an API key
instead, follow its instructions for the `X-API-Key` header; do not put it in
the URL.

## Responses, errors and diagnostics

Many successful operations return a `data` value and `meta.request_id`.
Response models differ by operation; read the OpenAPI response schema rather
than assuming a universal envelope.

API errors use a structured payload with a machine-readable code, message,
details and request ID. For example:

```json
{
  "error": {
    "code": "AUTHENTICATION_REQUIRED",
    "message": "Authentication is required.",
    "details": []
  },
  "meta": {
    "request_id": "request-id-from-the-response"
  }
}
```

Common error codes include `AUTHENTICATION_REQUIRED`, `ACCESS_DENIED`,
`RESOURCE_NOT_FOUND`, `RESOURCE_CONFLICT`, `VALIDATION_ERROR`,
`RATE_LIMIT_EXCEEDED` and `SERVICE_UNAVAILABLE`. Keep the request ID, route,
HTTP method and sanitized error code when reporting a failure. Never include a
token, password, credential body or source record.

## Documentation limits

The public portal does not proxy API calls, accept credentials or provide a
Try It console. It does not publish an independent Python SDK, historical
release contracts, a sandbox endpoint or sandbox credentials. Use the
deployment-generated schema for exact request and response contracts.

## Related guides

- [Getting started](/docs/getting-started)
- [Dashboard guide](/docs/dashboard-guide)
- [Security and access boundaries](/docs/security)
- [Pipeline lifecycle](/docs/pipelines)
- [Processing and data quality](/docs/processing)
- [Storage and datasets](/docs/storage)
- [Retrieval and knowledge bases](/docs/rag)
