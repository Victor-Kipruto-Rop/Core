---
slug: dashboard-guide
title: Dashboard guide
description: Navigate workspace tools and understand the current dashboard workflows, access rules, and planned areas.
category: Dashboard
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - dashboard
  - workspace
  - navigation
  - data source
  - pipeline
  - permissions
  - command palette
---

The Core dashboard is a workspace-scoped console. Its route structure is
`/w/{workspaceSlug}/...`; the active workspace is part of the route, and the
workspace selector switches the console to another workspace you can access.
The dashboard does not use a separate project resource in the current API.

## Sign in and select a workspace

1. Open the dashboard origin supplied by your Core operator and sign in using
   the identity provider configured for that deployment.
2. Select a workspace from the workspace picker. Use **New workspace** only
   when your account is allowed to create one.
3. Confirm the workspace name in the console navigation before creating or
   changing data sources, pipelines, datasets or knowledge bases.

The dashboard can only show workspaces returned to your identity. A visible
page or link does not grant permission to read or change its data; API routes
enforce authorization independently.

## Navigate the workspace

The sidebar groups the currently available console pages. Items that are
permission-gated may be hidden, and the exact set can differ by workspace.

| Navigation group | Available workspace areas |
| --- | --- |
| Workspace | Overview and workspace summary |
| Data engineering | Data sources, connector registry, pipelines and pipeline runs |
| Data management | Datasets, data catalog, business glossary, processing and cloud storage |
| AI and knowledge | Knowledge bases and the AI playground |
| Operations | Workspace monitoring, services, pipeline health, data operations, infrastructure views, alerts, logs, traces, notifications, alert rules, escalation policies and audit logs |
| Administration | Workspace settings |

Use the command palette with **Ctrl+K** or **Command+K** to search navigation,
workspaces and available resources. Search results are permission-filtered;
they are not an alternative authorization mechanism.

### Navigation permissions

The sidebar uses these read permissions to decide whether to show available
pages. This is only the navigation visibility check; individual API operations
also enforce their own action-specific permissions.

| Dashboard area | Navigation permission |
| --- | --- |
| Workspace overview and settings | `workspace.read` |
| Data sources | `data_sources.read` |
| Connector registry | `connectors.read` |
| Pipelines and pipeline runs | `pipelines.read` |
| Datasets, catalog, glossary, processing and knowledge bases | `datasets.read` |
| Cloud storage | `storage.connections.read` |
| Monitoring, services, logs, traces and alerts | `monitoring.read` |
| Notifications and notification alert tools | `workspace.read` |
| Audit logs | `audit_logs.read` |

An item can be hidden when the user lacks its read permission. A user who can
open a page may still lack permission to create, publish, delete or otherwise
change its resources.

### Workspace page and API map

The dashboard route suffixes below are relative to `/w/{workspaceSlug}` on the
dashboard origin. The dashboard uses a human-readable workspace slug in its
URL; the API paths use the workspace ID. The dashboard resolves the selected
slug to the workspace context before making API requests. Do not substitute a
slug where an API request expects an ID.

| Dashboard page | Route suffix | API resources and related guide |
| --- | --- | --- |
| Overview | `/overview` | Workspace summary and current workspace context. See [Core concepts](/docs/concepts). |
| Onboarding | `/onboarding` | Workspace onboarding state and readiness operations. The page exists for applicable setup flows; the sidebar item is marked Planned. |
| Connector registry | `/connectors` | `GET /api/v1/connectors` and connector details. See [source connectors](/docs/data-sources/connectors). |
| Data sources | `/data-sources` | Workspace data-source CRUD, connection test, discovery, preview and sync operations. See [source connectors](/docs/data-sources/connectors#configure-and-validate-a-source). |
| Pipelines | `/pipelines` | Pipeline list and creation; detail routes use `/pipelines/{pipelineId}`. Draft, validation, publish and version operations. See [pipeline lifecycle](/docs/pipelines). |
| Pipeline runs | `/pipeline-runs` | Run history; details use `/pipeline-runs/{runId}` with task, log and metrics views. See [monitoring](/docs/monitoring#workspace-api-resources). |
| Datasets | `/datasets` | Dataset list and detail routes use `/datasets/{datasetId}`. Includes versions, catalog metadata and recorded lineage. See [catalog and lineage](/docs/catalog). |
| Data catalog | `/data-catalog` | Dataset discovery, profile and classification review. See [catalog and lineage](/docs/catalog#find-a-dataset-and-inspect-its-versions). |
| Business glossary | `/data-catalog/glossary` | Workspace glossary terms. See [catalog and lineage](/docs/catalog#maintain-glossary-terms). |
| Data quality | `/processing` | Processing runs and quarantine results. See [processing](/docs/processing) and [data quality](/docs/data-quality). |
| Cloud storage | `/storage` | Storage connections, objects, uploads, downloads and exports. See [storage](/docs/storage). |
| Knowledge bases | `/knowledge-bases` | Knowledge-base list and detail routes use `/knowledge-bases/{kbId}`. Includes documents, jobs, grants and indexing status. See [retrieval and knowledge bases](/docs/rag). |
| AI playground | `/rag` | Configured retrieval, prompt templates, evaluation sets and model comparisons. See [retrieval and knowledge bases](/docs/rag). |
| Monitoring | `/monitoring` and child routes | Workspace monitoring, services, pipeline health, data operations, infrastructure, alerts, logs and traces. See [monitoring](/docs/monitoring). |
| Notifications | `/notifications` | Workspace notification inbox, read state and delivery views. See [monitoring and notifications](/docs/api-reference#monitoring-and-notifications). |
| Alert management | `/notification-alerts`, `/notification-alert-rules`, `/notification-escalation-policies` | Workspace notification alerts, rules and escalation policies. See [monitoring and notifications](/docs/api-reference#monitoring-and-notifications). |
| Audit logs | `/audit-logs` | Workspace audit records. See [security and access boundaries](/docs/security). |
| Settings | `/settings` | Workspace settings available to the signed-in user. Settings operations remain subject to workspace permissions and deployment policy. |

This map reflects dashboard route files and registered API groups. The
dashboard can combine several API resources in one screen, and a route can
return an access or configuration error even when its page is present.

## Connect a data source

1. Open **Connectors** to review connector types registered by the API. A
   connector is a type; it is not a configured source or proof that the
   provider is reachable.
2. Open **Data sources** and create a source using an enabled connector.
3. Follow that connector's schema for non-secret settings. Supply secrets only
   through the credential inputs, never in ordinary configuration, pipeline
   definitions or screenshots.
4. Test the connection. If supported, discover streams and preview a small
   sample before starting a sync.
5. Review source runs, errors and checkpoints when the connector supports
   them.

The built-in registry currently includes PostgreSQL, MySQL, MongoDB, REST API,
GraphQL, CSV, JSON, Excel, Parquet, PDF, S3-compatible storage, RSS, inbound
webhooks and Google Drive. External credentials, network access and deployment
configuration determine which sources can actually connect.

For exact connector fields, use the connector registry response and the
deployment schema. The dashboard's connector detail view and the
[connector reference](/docs/data-sources/connectors) describe which operations
the current connector reports; do not assume capability parity between types.

## Build and run a pipeline

1. Open **Pipelines** in the intended workspace. Create a pipeline or use a
   published template when an applicable template is available.
2. Edit and save the draft definition. Keep the source, transformation and
   output references within the selected workspace.
3. Validate the draft and correct reported issues before publishing it.
4. Publish a version when the definition is ready. Review version history
   before restoring or replacing an existing version.
5. Start a run only after confirming the selected pipeline version and its
   source access. Run requests are asynchronous: acceptance is not a
   successful-completion result.
6. Open **Pipeline runs** to inspect status, tasks, logs, metrics and available
   retry or cancellation actions.

Execution depends on the workers and integrations configured for the
deployment. A pipeline may be valid even when a required source, worker or
external service is unavailable.

## Review processing and data

- **Processing** starts a workspace processing run with input records,
  supported operations and quality rules. Inspect valid output, profile data
  and quarantine results before using the generated dataset.
- **Datasets** and **Data catalog** show registered dataset metadata and
  versions. The catalog also supports classification and glossary operations.
- **Cloud storage** manages configured storage connections and supported
  objects, uploads, downloads and exports. The available provider and operation
  set depends on deployment configuration.
- **Data lineage** is returned for recorded relationships. It is not a
  guarantee that external transformations or manual changes are represented.

See [processing](/docs/processing),
[data quality](/docs/data-quality),
[storage and datasets](/docs/storage) and
[catalog and lineage](/docs/catalog) for API-backed details and limitations.

## Use knowledge bases and the AI playground

Create a knowledge base before indexing documents. Review indexing jobs,
document state, usage and access grants. Retrieval uses the configured
embedding and vector services; generated answers additionally require an
authorized model provider. Provider credentials remain server-side.

The **AI playground** exposes prompt templates, evaluation sets and
model-comparison workflows in the current dashboard. Results depend on
configured models and services. A published UI or route does not guarantee
that a provider is enabled or that a request will complete.

Read [retrieval and knowledge bases](/docs/rag) and
[security and access boundaries](/docs/security) before indexing or querying
workspace data.

## Monitor operations and notifications

Workspace monitoring provides available service and pipeline summaries,
logs, traces, alerts and data-operations views. The platform infrastructure
view is operator-oriented and may require additional authorization.

The notifications area includes the inbox, alert records, alert rules,
escalation policies and configured delivery channels. A rule or channel is
useful only when its required worker, provider and delivery configuration is
healthy. Use a request ID and sanitized error code when escalating a failure.

## Areas marked as planned

The dashboard navigation currently labels these areas **Planned** rather than
exposing them as available workspace pages:

- The onboarding sidebar destination and pipeline schedules. The guided
  onboarding flow still exists for applicable workspace setup; its navigation
  item is what is marked planned.
- Standalone data-lineage navigation.
- Document, embedding and vector-index administration pages, conversation
  history and AI evaluation navigation.
- Dedicated member and role administration, API-key, credential and
  service-account management, and usage or billing screens.

Some related API operations may exist. A backend route does not mean that a
dashboard workflow is available, approved for your account or configured for
your deployment. Use the deployment's OpenAPI schema for the API contract.

## Troubleshooting

- **Workspace or page is missing:** verify the selected workspace and ask an
  administrator to confirm your role and permissions.
- **Source setup fails:** compare the settings with that connector's current
  schema, check the separate credential input and verify network access.
- **A run stays queued or fails:** inspect the run and task status, then check
  worker and service health before retrying.
- **Data is absent:** confirm the operation completed and that you are viewing
  the workspace where its output was registered.
- **An API request fails:** retain its request ID and sanitized error code.
  Remove credentials, personal data and source records from support reports.

For general terminology, see [Core concepts](/docs/concepts). For request
contracts, continue to the [API routes and reference](/docs/api-reference).
