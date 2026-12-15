---
slug: pipelines
title: Pipeline lifecycle
description: Create a workspace pipeline, edit and validate its draft, publish a version, start a run, and diagnose the resulting tasks.
category: Pipelines
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - pipeline
  - draft
  - validation
  - publish
  - run
  - orchestration
  - tasks
---

A Core pipeline is a workspace-scoped workflow definition with a mutable
draft and published versions. Validation checks a draft; publishing creates a
version that can be executed. A run is a separate asynchronous execution
record with its own status, tasks, logs and metrics.

The pipeline definition schema is versioned. This guide deliberately does not
invent a generic YAML or JSON workflow DSL. Use the dashboard builder and the
deployment's generated OpenAPI request schema for the definition fields and
supported task types.

## Dashboard workflow

Open **Pipelines** inside the intended workspace. The dashboard routes are
`/w/{workspaceSlug}/pipelines` and
`/w/{workspaceSlug}/pipelines/{pipelineId}`. Open **Pipeline runs** at
`/w/{workspaceSlug}/pipeline-runs`; a run detail uses
`/w/{workspaceSlug}/pipeline-runs/{runId}`.

For exact routes and permissions, see the
[dashboard page and API map](/docs/dashboard-guide#workspace-page-and-api-map).
Pipeline and run pages are permission-aware; deep links do not grant access.

## Before creating a pipeline

- Select the workspace that owns the sources and output datasets.
- Confirm each data source exists, has usable credentials and passes its
  connector test.
- Confirm the deployment has the workers and external integrations needed by
  the tasks in the proposed pipeline.
- Review the deployment's pipeline definition schema and task types. Task
  availability is not universal across releases or deployments.

## Draft, validate and publish

The API route family is:

```text
GET    /api/v1/workspaces/{workspace_id}/pipelines
POST   /api/v1/workspaces/{workspace_id}/pipelines
GET    /api/v1/workspaces/{workspace_id}/pipeline-templates
POST   /api/v1/workspaces/{workspace_id}/pipelines/from-template/{template_key}
GET    /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/draft
PUT    /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/draft
POST   /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/validate
POST   /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/publish
GET    /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions
GET    /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions/{version_id}
GET    /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/versions/compare
```

In the dashboard:

1. Create a pipeline in the correct workspace, or start from a template
   returned by that deployment. A template is a starting definition, not a
   guarantee that its referenced resources are configured.
2. Edit the draft and select only resources available to the workspace.
   Review validation errors inline and save changes before leaving the page.
3. Validate the draft. Resolve missing resource references, unsupported task
   types and invalid task settings before publishing.
4. Publish only after confirming the version and source/output scope. Use the
   version list and comparison view to review what changed.
5. To pause, resume, archive, restore or duplicate a pipeline, use the
   action available in the dashboard or its API route. The action may be
   rejected when the current pipeline state or caller permission does not
   allow it.

The API supports explicit draft reads and writes, validation, publication,
version history and version comparison. Exact validation messages, required
fields, status codes and version semantics are defined by the active
OpenAPI schema.

## Start a run and follow execution

Start a run from a published pipeline version. The API route is:

```text
POST /api/v1/workspaces/{workspace_id}/pipelines/{pipeline_id}/run
```

The route returns `202 Accepted`: the API has accepted asynchronous work, not
confirmed successful execution. Follow the run using:

```text
GET  /api/v1/workspaces/{workspace_id}/pipeline-runs
GET  /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}
GET  /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}/tasks
GET  /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}/logs
GET  /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}/metrics
POST /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}/cancel
POST /api/v1/workspaces/{workspace_id}/pipeline-runs/{run_id}/replay
```

Retry is a separate operation and is available only for eligible run/task
states. Use the deployment OpenAPI contract to confirm the exact retry path
and request body. Do not retry or replay a run before identifying the failed
task and addressing its cause.

The dashboard's **Pipeline runs** list and run-detail page correspond to these
resources. See [Monitoring runs and service health](/docs/monitoring#workspace-api-resources)
for log, metric and dependency investigation.

## Schedules and event triggers

The API registers pipeline schedule and event-subscription routes. The
dashboard currently marks **Schedules** as Planned; do not treat an API route
as an available dashboard workflow. Scheduled or event-driven execution also
depends on the scheduler, workers, event source and deployment policy being
configured.

For deployments that authorize schedule or trigger API use, inspect the
schedule/trigger schemas in the generated OpenAPI document. The public guide
does not promise a particular cron syntax, timezone default, overlap policy
or delivery behavior.

## Common failures

- **The pipeline is not listed:** confirm the selected workspace and
  `pipelines.read` access.
- **Draft validation fails:** check the current pipeline schema, task type,
  configuration and workspace resource references.
- **Publish is rejected:** re-read the pipeline and its draft; the resource
  may have changed, validation may be stale or your role may lack permission.
- **Run remains queued:** check the returned run status and operator-visible
  worker/scheduler health. A queue state is not a successful completion.
- **A task fails:** inspect its structured error and logs, then test the
  specific source or service. Retry only after resolving a transient or
  corrected failure.
- **A replay duplicates output:** confirm the task's idempotency behavior and
  intended target before replaying. Do not assume every task is safe to run
  twice.

## Related documentation

- [Dashboard guide](/docs/dashboard-guide#build-and-run-a-pipeline)
- [Source connectors](/docs/data-sources/connectors)
- [Processing and quality rules](/docs/processing)
- [Monitoring runs and service health](/docs/monitoring#workspace-api-resources)
- [API routes and reference](/docs/api-reference#pipelines-schedules-triggers-and-runs)
- [Security and access boundaries](/docs/security)
