---
slug: processing
title: Data processing
description: Submit a bounded workspace processing request, apply supported transformations and quality rules, then inspect the registered dataset version and quarantine.
category: Data Processing
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - processing
  - transformations
  - records
  - Parquet
  - dataset
  - quarantine
---

Core exposes a workspace-scoped processing API for a bounded set of JSON
records. The operation validates the transformation contract, applies
transformations, evaluates quality rules, separates valid records from
quarantined records, profiles the valid output and registers a dataset
version.

This request processor is distinct from a pipeline run. The processing route
executes the supplied records in the API request; a pipeline run is an
asynchronous orchestration operation handled through the pipeline-run
resources.

## Dashboard entry point

Open **Data quality** under the workspace's data-management navigation. The
dashboard route is `/w/{workspaceSlug}/processing`. It uses the selected
workspace and the current user's permissions; the UI route does not bypass
API authorization.

For the full workspace page map, see the
[dashboard guide](/docs/dashboard-guide#workspace-page-and-api-map). For
pipeline-managed transformation, see the
[pipeline lifecycle](/docs/pipelines#draft-validate-and-publish).

## Request contract

Create a processing run with:

```text
POST /api/v1/workspaces/{workspace_id}/processing/runs
```

The request fields are:

| Field | Required | Constraints and meaning |
| --- | --- | --- |
| `name` | Yes | 2–255 characters; names the processing run and its dataset. |
| `records` | Yes | At least one JSON object; at most 100,000 records. |
| `operations` | No | Transformation operations; at most 100. Defaults to an empty list. |
| `rules` | No | Quality rules; at most 100. Defaults to an empty list. |

The route returns `201 Created` after processing and dataset registration
succeed. Validation, Parquet conversion, object-store, database or manifest
verification errors can fail the request; an HTTP error means the output must
not be assumed complete.

The API schema on the running deployment remains authoritative for exact
response fields and any limits introduced in later releases.

## Supported transformations

Operations are applied in array order, before quality rules:

| `op` | Fields | Behavior |
| --- | --- | --- |
| `rename` | `from`, `to` | Renames a column. Both values must be strings. |
| `cast` | `column`, `to` | Casts an existing column to `integer`, `float`, `string` or `boolean`. Invalid values become null rather than rejecting the entire batch. |
| `filter` | `column`, `operator`, and usually `value` | Keeps records matching `equals`, `not_equals`, `greater_than`, `less_than` or `is_present`. |
| `drop` | `column` | Removes the named column when present. |
| `fill` | `column`, `value` | Replaces null values in the named column. |

The contract rejects unknown operations and incomplete required fields with a
validation error. A filter whose column is absent leaves the frame unchanged;
do not use filtering as a schema assertion.

## Example request

This example uses synthetic records and only supported operations. It renames
the field before checking it, so the quality rule runs against `email`:

```json
{
  "name": "sample-contact-check",
  "records": [
    { "raw_email": "reader@example.test", "active": true },
    { "raw_email": "not-an-email", "active": false }
  ],
  "operations": [
    { "op": "rename", "from": "raw_email", "to": "email" }
  ],
  "rules": [
    { "column": "email", "rule": "email" }
  ]
}
```

The second record fails the email rule and is quarantined. Never replace
synthetic values in a documentation example with customer records or secrets.
For available rule types and how to interpret failures, see
[Data quality and quarantine](/docs/data-quality).

## Results and dataset storage

After processing:

1. Valid records are written as JSON and Parquet output.
2. Failed records are written to quarantine output with a record index
   and failed-rule information.
3. A schema and profile are inferred from valid records.
4. The workspace dataset matching the run name is created or updated.
5. A new dataset version is registered with a manifest and checksum metadata.

The current processing implementation writes through its local raw-object
store and registers the generated dataset in the Silver layer. This behavior
is not a promise of arbitrary-scale distributed processing, a managed
warehouse destination or a connection to every configured storage provider.
Use [Storage, datasets and exports](/docs/storage) for the separate
workspace storage API.

The dashboard lists processing runs and exposes quarantine results where the
caller has access. At the API layer, use:

```text
GET /api/v1/workspaces/{workspace_id}/processing/runs
GET /api/v1/workspaces/{workspace_id}/processing/runs/{run_id}/quarantine
```

The deployed OpenAPI schema defines filtering, pagination and response
details. Quarantine may contain original input values; restrict access and
avoid copying record payloads into support requests.

## Failure handling

- **422 validation error:** check the request fields, operation name, required
  operation fields and quality-rule value type.
- **Parquet conversion error:** inspect whether the valid records contain
  incompatible nested or mixed values. The API can reject data that cannot
  be converted to its output format.
- **Dependency or storage error:** retain the request ID, check API readiness
  and ask the deployment operator to inspect the configured object store.
- **Unexpected counts:** compare input, valid and quarantine counts, then
  inspect failed rules and record indices in the quarantine view.
- **Repeat submission:** use a new run name only when a distinct output is
  intended. Re-submitting the same name can update the matching dataset and
  create another dataset version.

## Related documentation

- [Data quality and quarantine](/docs/data-quality)
- [Catalog and lineage](/docs/catalog)
- [Storage, datasets and exports](/docs/storage)
- [Dashboard guide](/docs/dashboard-guide#review-processing-and-data)
- [API routes and reference](/docs/api-reference#processing-datasets-catalog-and-storage)
