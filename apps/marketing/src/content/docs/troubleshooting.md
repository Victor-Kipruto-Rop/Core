---
slug: troubleshooting
title: Troubleshooting common workflows
description: Diagnose authentication, source, pipeline, processing, storage, retrieval and telemetry issues using the deployed API contract.
category: Operations
order: 2
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - troubleshooting
  - errors
  - connection
  - pipeline
  - API
  - request ID
---

Start with the exact request or dashboard action that failed. Record the
route, HTTP status, machine-readable error code, request ID and approximate
UTC time. Use the API schema for the deployed release to confirm request
fields and constraints. Do not retry an operation until you know whether it
was rejected, accepted for asynchronous work or completed with a failure.

## Read an API error safely

Core API errors use a machine-readable error code, a human-readable message
and request metadata that includes a request/correlation ID. The exact error
details vary by route. Share the route, status, code, request ID and
sanitized message with an authorized operator; remove API keys, bearer
tokens, credential values, personal data and full request payloads.

Common distinctions:

- `401` means authentication is required or was not accepted at the API
  boundary. Check the deployment's approved authentication method.
- `403` means a permission, policy or deployment gate rejected the action.
  Check workspace access, the required permission and any operator-controlled
  mutation restrictions; do not retry unchanged.
- `404` means the requested resource is unavailable. Confirm the workspace
  and resource identifiers; protected APIs may intentionally avoid exposing
  inaccessible resources.
- `409` usually indicates a state conflict, such as a resource that is
  already active, archived or being modified. Inspect current state before
  repeating the action.
- `413` indicates that a request or resource exceeds an endpoint limit. Use
  the endpoint's supported alternative rather than resubmitting the same
  payload.
- `422` indicates invalid input or a violated validation rule. Compare the
  submitted fields and values with the deployment's OpenAPI schema.
- `503` indicates that a required backend or dependency is unavailable. The
  operator may need to restore a worker, database, vector service, storage
  service or telemetry backend.

These are general interpretations, not a substitute for the endpoint's
documented error contract.

## Authentication or authorization fails

For production `/api/v1` routes, verify the approved `Authorization` or
`X-API-Key` authentication mechanism. A header can pass the outer
authentication-presence check while the credential is still invalid or
lacks workspace access. Confirm the workspace UUID, membership, service
principal and route-specific permission with an administrator. Do not put
credentials in frontend code, URLs or browser storage. See
[Security and access boundaries](/docs/security).

## Source connection or sync fails

1. Confirm the workspace and data-source ID.
2. Compare the source configuration with the specific connector's schema;
   connector types do not share one universal configuration.
3. Confirm required credentials were entered through the protected
   credential workflow and have not expired.
4. Run the connector's test operation before discovery, preview or sync.
5. Check whether the deployment can reach the source host and whether the
   source credential permits the requested operation.
6. Inspect the returned error code and source-run state. Avoid repeatedly
   retrying configuration, authorization or network-policy failures.

See the [source connector reference](/docs/data-sources/connectors) for
connector-specific constraints and
[Monitoring](/docs/monitoring) for run logs and status.

## Pipeline validation or run fails

Validate the draft before publishing. If a pipeline run returns `202
Accepted`, it has only been queued; poll the run resource, then inspect its
tasks, logs and metrics. Compare timestamps and identifiers from the same
run. Confirm the worker is available and the source and destination
connections are usable before retrying or replaying.

A retry, replay or cancellation is a state-changing operation and may have
side effects. Confirm the run state and expected downstream impact first.
See the [pipeline lifecycle](/docs/pipelines).

## Processing or quality results are unexpected

Processing requests are handled synchronously and return after the run
completes; they do not follow the pipeline's queued `202` flow. Check the
processing run result, configured operations, rule outcomes and quarantine
records. Confirm the input record/operation/rule counts are within the
documented limits. See [Processing records](/docs/processing) and
[Data quality and quarantine](/docs/data-quality).

## Storage upload, download or deletion fails

- For direct upload `413` responses, use the multipart upload workflow when
  the object is within the configured maximum upload size.
- For object content `413`, use the documented download or streaming route;
  the direct `/content` response is limited to 5 MiB.
- For multipart failures, inspect the upload state and part ETags; complete
  only after required parts are present. Cancel abandoned sessions.
- For quota errors, check committed and reserved workspace bytes.
- For a failed connection, run its test operation and check destination
  permissions and operator configuration.
- For deletion conflicts, check active legal holds, dataset references and
  retention policy before changing state.

See [Storage, datasets and exports](/docs/storage) for route names and
storage-specific constraints.

## Retrieval or indexing returns no results

Confirm the stored object belongs to the intended workspace, the indexing
job completed successfully and the knowledge base is active. Check the
request's knowledge-base IDs and search strategy, and verify that the
requesting user has document access. Semantic/hybrid search requires an
authorized embedding service; retrieval may be unavailable if Qdrant or its
worker is down. Check whether the query is using a knowledge-base search or
the separate RAG retrieval endpoint. See
[Retrieval and knowledge bases](/docs/rag).

## Logs, traces or health checks are unavailable

Use the request ID, time range and run identifier to correlate evidence. A
workspace service with a missing or stale connection test can be reported as
`unknown`; that is not proof of failure or health. Empty logs/traces can
mean no matching telemetry was received, while `503` indicates a configured
monitoring backend could not be queried. Ask the deployment operator to
confirm backend configuration and ingestion. See
[Monitoring runs and service health](/docs/monitoring).

## Escalate safely

Provide the relevant route, workspace/resource ID where permitted,
approximate UTC time, HTTP status, error code and request ID. Include a
sanitized description of the action and what you expected. Never send
passwords, tokens, API keys, private source data, credential values or raw
payloads through an unapproved support channel.

## Related documentation

- [API routes and reference](/docs/api-reference)
- [Security and access boundaries](/docs/security)
- [Source connectors](/docs/data-sources/connectors)
- [Pipeline lifecycle](/docs/pipelines)
- [Storage, datasets and exports](/docs/storage)
- [Retrieval and knowledge bases](/docs/rag)
- [Monitoring runs and service health](/docs/monitoring)
