---
slug: data-quality
title: Data quality and quarantine
description: Configure the supported processing rules, understand when records are quarantined, and trace results through the dashboard and API.
category: Data Processing
order: 2
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - data quality
  - validation
  - quality rules
  - quarantine
  - rejected records
---

Core evaluates quality rules as part of a workspace processing run. A rule
failure marks that record for quarantine; it does not, by itself, fail the
entire batch. Valid output and quarantined output are stored separately and
the run records counts and quality-error metadata.

Quality rules are not a standalone organization-wide quality score or
anomaly-detection service. They are the rule types implemented by the current
processing contract.

## Where to review quality results

Open the workspace **Data quality** page at
`/w/{workspaceSlug}/processing`. Select the processing run to compare its
input, valid and quarantine counts. Inspect the failed-rule information before
using output downstream.

The API starts a processing run with
`POST /api/v1/workspaces/{workspace_id}/processing/runs`; the body includes a
`rules` array. Read quarantine using
`GET /api/v1/workspaces/{workspace_id}/processing/runs/{run_id}/quarantine`.
See the [processing guide](/docs/processing#request-contract) for the full
request shape and
[dashboard guide](/docs/dashboard-guide#review-processing-and-data) for the
related screen.

## Supported rule contract

Each rule has a `column` name, a `rule` type and, for some rules, a `value`.
The current contract rejects unknown fields and rule names.

| Rule | Pass condition | `value` requirements |
| --- | --- | --- |
| `required` | The column value is neither null nor a whitespace-only string. | Not used. |
| `email` | A string matches the implementation's basic email pattern. | Not used. This is format screening, not mailbox verification. |
| `regex` | The string contains a match for the supplied regular expression. | Required string or other value converted to text by the runtime; use a string. Matching uses search semantics, not an implicit full-string anchor. |
| `min` | A numeric record value is greater than or equal to the numeric threshold. | Required number. |
| `max` | A numeric record value is less than or equal to the numeric threshold. | Required number. |
| `in` | The record value equals one of the values in the allowed list. | Required list. |

The runtime treats a missing column as a failed value for each rule: required
and email checks fail; numeric and allowed-value checks fail because the
record value is not of the required form. Use schema discovery and
transformation steps to make the intended column names explicit.

## Example rules

This rules array is compatible with the current API contract:

```json
[
  { "column": "email", "rule": "email" },
  { "column": "status", "rule": "in", "value": ["active", "paused"] },
  { "column": "age", "rule": "min", "value": 18 },
  { "column": "external_id", "rule": "regex", "value": "^[A-Z]{2}-[0-9]+$" }
]
```

Rules run on the transformed record. For example, a `rename` operation in
`operations` runs before these rules are evaluated. See
[supported transformations](/docs/processing#supported-transformations).

## How quarantine results are represented

The processor evaluates each record and records the failed rule names as
`column:rule` strings, together with a record index. Failed records are kept
in quarantine with their data and metadata; valid records are serialized to
the output dataset. The run response and quarantine endpoint provide the
authoritative structure for the deployed API version.

Quarantine can contain sensitive source values. Treat it with the same access
controls as the source, restrict exports and screenshots, and do not paste
record contents into a support request.

## Troubleshooting

- **A rule is rejected before processing:** check the rule name, column,
  numeric threshold, regex value or membership list. Unknown fields are
  rejected.
- **Unexpected records are quarantined:** compare the exact transformed
  column name and value with the rule. A regex uses search matching; add
  `^` and `$` when you need to constrain the whole string.
- **No records match an `in` rule:** verify JSON types as well as text. For
  example, the number `1` and the string `"1"` are different values.
- **A run fails rather than quarantining rows:** review the run-level
  validation and storage error. Transformation contract errors and output
  conversion errors are request/run failures, not ordinary row-level quality
  failures.
- **Quarantine data is missing from the dashboard:** confirm the run belongs
  to the selected workspace and that your identity can read its processing
  results.

## Related documentation

- [Data processing](/docs/processing)
- [Catalog and lineage](/docs/catalog)
- [Pipeline lifecycle](/docs/pipelines#start-a-run-and-follow-execution)
- [Monitoring runs and service health](/docs/monitoring)
- [API routes and reference](/docs/api-reference#processing-datasets-catalog-and-storage)
