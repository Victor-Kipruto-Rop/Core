---
slug: data-sources/connectors
title: Source connectors
description: Review the connector types registered in Core and the common configure, test, discover and preview workflow.
category: Data Sources
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - integrations
  - connector
  - PostgreSQL
  - MySQL
  - MongoDB
  - REST API
  - GraphQL
  - CSV
  - S3
---

Core's API maintains a connector registry. Each registered connector supplies a configuration schema and declares runtime capabilities such as connection testing, discovery, preview, pagination or file handling. A registry entry is not a guarantee that its external dependency is reachable or configured in a particular environment.

## Connector types in the current registry

| Category | Registered connector types |
| --- | --- |
| Databases | PostgreSQL, MySQL, MongoDB |
| APIs and events | REST API, GraphQL, RSS, inbound webhooks |
| Files and documents | CSV, JSON, Excel, Parquet, PDF |
| Cloud storage | S3-compatible storage, Google Drive |

This list reflects the built-in connector registrations. The API registry is authoritative for the active deployment.

## Connector configuration reference

The registry returns a JSON Schema for each connector. These summaries name
the current implementation's important settings; use the live schema to
confirm required fields and defaults before creating a source.

| Connector | Configuration and credential boundary | Important behavior |
| --- | --- | --- |
| PostgreSQL and MySQL | Configuration uses `host`, `port`, `database`, `username`, and exactly one of `table` or `query`. Put the password in the separate workspace credential. | Optional `cursor_field` enables cursor-based extraction; `batch_size` defaults to 500 and is limited to 1–5,000. Query mode accepts read-only `SELECT` statements. |
| MongoDB | Configuration uses `host`, `port` (default 27017), `database`, `collection`, `cursor_field` (default `_id`) and `batch_size`; username/password belong in the separate credential. | The connector uses the configured cursor field for ordered incremental pages. MongoDB query semantics are not SQL semantics. |
| REST API | Required `endpoint`; optional `method` (`GET` or `POST`), `path`, scalar `params`, `page_size` (default 100, maximum 1,000), `data_path`, next-page fields, cursor parameter, timeout and request rate. Credentials are separate. | Requests parse JSON records from a top-level array, an object containing `data`, `results`, `items` or `records`, or a configured `data_path`. The request uses configured query parameters; this connector does not expose a general request-body field. |
| GraphQL | Required `endpoint`, `query` and `root_field`; optional `variables`, `cursor_variable`, `next_cursor_path`, timeout and request rate. Credentials are separate. | Sends a GraphQL POST with `query` and `variables`; a response with GraphQL `errors` is treated as an operation error. |
| CSV, JSON, Excel, Parquet and PDF | Configuration uses a `path` relative to the operator-configured connector file root. Excel can select a `sheet`. | Files outside the root, files over 100 MiB and unsupported file extensions are rejected. PDF extraction returns page text where extractable; it is not OCR. |
| S3-compatible storage source | Configuration uses `bucket`, optional `prefix`, optional `endpoint_url`, optional `region` and `page_size`. Access and secret keys are provided through the separate credential. | Reads objects from the configured bucket/prefix. The current connector limits an individual source object to 16 MiB. This input connector is distinct from Core's workspace storage API. |
| RSS | Configuration uses `url` and optional `timeout_seconds`. | Reads feed items from a reachable feed. External network policy and upstream limits still apply. |
| Inbound webhooks | Configuration uses `stream_name` (default `events`). The signing secret is separate from ordinary source configuration. | This is an inbound event path, not a polling source: connection test, discover and preview are not supported. The ingest request validates a signed JSON object or array of objects. |
| Google Drive | Optional `folder_id`, `mime_types` and `page_size`. Access tokens or OAuth refresh credentials are supplied through the protected credential mechanism. | Requires the deployment's Google OAuth integration and an authorized account; pagination and file access depend on granted scopes and provider access. |

## Configure and validate a source

1. Retrieve the registered connector definitions from `GET /api/v1/connectors`.
2. Select a connector and use its published `config_schema` for non-secret connection settings.
3. Create a workspace-scoped data source. Send credentials only through the supported credential input; do not put secrets in `configuration`.
4. Test the connection, then discover streams and preview a small sample before running ingestion.
5. Review the source run and its checkpoint state where that connector supports sync.

The connector operations are workspace-scoped under `/api/v1/workspaces/{workspace_id}/data-sources/{source_id}`. The API's OpenAPI page documents request and response schemas for the deployed version.

The principal source operations are:

```text
GET    /api/v1/workspaces/{workspace_id}/data-sources
POST   /api/v1/workspaces/{workspace_id}/data-sources
GET    /api/v1/workspaces/{workspace_id}/data-sources/{source_id}
PATCH  /api/v1/workspaces/{workspace_id}/data-sources/{source_id}
DELETE /api/v1/workspaces/{workspace_id}/data-sources/{source_id}

POST   /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/test
POST   /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/discover
GET    /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/preview
POST   /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/sync
GET    /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/runs
GET    /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/checkpoints
```

The API also exposes run detail, batch, file, retry, cancellation and
webhook-ingestion operations. Connector capabilities determine which operations
are meaningful; for example, webhooks receive events and do not provide
polling preview. See the [API route guide](/docs/api-reference#connectors-and-data-sources)
for the route family and the deployment's OpenAPI schema for exact request
fields.

## Example: REST source configuration

The REST connector accepts an endpoint and optional path/method configuration.
This valid minimal example contains only a reserved placeholder host and no
credential:

```json
{
  "endpoint": "https://api.example.test",
  "method": "GET",
  "path": "/records",
  "page_size": 100
}
```

REST configuration also supports query parameters, a response data path and configured cursor/next-URL fields. Check the connector schema and the upstream API's pagination contract before relying on pagination.

The HTTP connector's default request timeout is 20 seconds (maximum 120), and
its default rate is 5 requests per second (maximum 100). Responses larger than
20 MiB are rejected. The connector does not follow redirects and validates
remote destinations; private-network access is governed by deployment
security policy rather than an arbitrary per-source option.

## Example: relational source

PostgreSQL and MySQL use host, port, database, username and exactly one of `table` or `query`. A password is supplied as a credential, separate from the configuration:

```json
{
  "host": "db.example.test",
  "port": 5432,
  "database": "analytics",
  "username": "core_reader",
  "table": "events",
  "batch_size": 500
}
```

The connector requires a database password credential. Query mode is restricted to read-only `SELECT` statements. Cursor-based incremental extraction is available when a valid cursor field is configured.

## Security and troubleshooting

- Grant source credentials only the read permissions required for the selected tables, objects or API resources.
- Use a TLS-protected connection where the source supports it, and follow the operator's approved network rules.
- Never include real credentials in examples, tickets or logs.
- A failed connection may indicate invalid configuration, a missing credential, DNS/network reachability, an upstream permission error or a source timeout. Inspect the sanitized error code and retry only after correcting the cause.
- REST API requests are subject to SSRF destination validation and response-size limits. Private-network access is not a general connector setting.
- File connector paths are resolved inside the configured file root; use a relative path and do not attempt to address host files outside that directory.

Incremental sync, pagination and webhook capability vary by connector. Consult the live registry's capability fields instead of assuming parity between connector types.

## PostgreSQL

The PostgreSQL connector reads a configured table or read-only query. It requires host, port, database, username and a password credential. It supports cursor-based incremental extraction when a valid cursor field is configured.

## MySQL

The MySQL connector reads a configured table or read-only query and uses a separate password credential. Its exact connection fields and available extraction capabilities are defined by the registered MySQL schema.

## MongoDB

MongoDB is registered as a document-database source. Use its active configuration schema and credential requirements from the connector registry; do not assume relational query or cursor semantics.

## REST API

REST API sources support configured HTTP endpoint paths and page-based or cursor/next-URL pagination. The connector accepts GET or POST as defined by its schema, applies rate limiting and validates remote destinations. Credentials are separate from connector configuration.

## GraphQL

GraphQL is registered as an API source. Check its active configuration schema and operations before use. Do not copy a REST pagination example into a GraphQL configuration.

## CSV

CSV files are read from the configured connector file root and parsed as records. Paths outside that root and files above the implementation size limit are rejected. File input is a full-read workflow, not an incremental database sync.

## JSON

JSON input must contain an object or array of record objects in a supported structure. The connector reads files only from the configured connector file root.

## Excel

Excel input reads supported `.xlsx` workbooks and can select a worksheet. A missing worksheet or unreadable workbook results in a connector error.

## Parquet

Parquet input is read in record batches from files within the configured connector file root. It does not imply that Core provides an external warehouse destination.

## PDF

PDF is registered as a document connector. Content extraction depends on the implementation and file validity; it should not be treated as a general-purpose document OCR service.

## S3-compatible storage

The registered S3 connector reads from an S3-compatible object API. Provider endpoints, credentials, bucket access and network availability must be configured for the deployment. Keep access keys out of pipeline definitions.

## RSS

RSS is registered as a feed source. Feed accessibility and content are determined by the upstream server and deployment network policy.

## Inbound webhooks

Inbound webhooks are registered as an event-source connector and are not
polled. They do not support connection test, discovery or preview. The
workspace-scoped route
`POST /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/webhook`
returns `202 Accepted` when it accepts the event. It accepts a signed JSON
object or array of objects. The `X-Webhook-Signature` header must use the
configured HMAC-SHA256 secret in the `sha256=<hex-digest>` format. Never put
the signing secret in source configuration or share it.

## Google Drive

Google Drive is registered as a connected-account file source. Availability depends on the deployment's OAuth integration and authorized account; do not paste OAuth tokens into connector configuration.

## Related documentation

- [API reference](/docs/api)
- [API route guide](/docs/api-reference#connectors-and-data-sources)
- [Dashboard guide](/docs/dashboard-guide#connect-a-data-source)
- [Core concepts](/docs/concepts)
- [Pipeline lifecycle](/docs/pipelines)
