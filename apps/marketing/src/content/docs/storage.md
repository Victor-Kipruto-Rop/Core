---
slug: storage
title: Storage, datasets and exports
description: Understand dataset versions and the workspace-scoped storage connection, object, upload and export APIs.
category: Storage and Data
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - storage
  - dataset
  - upload
  - export
  - object
  - version
---

Core exposes workspace-scoped APIs for dataset metadata and versions, storage connections, objects, uploads, retention policies, reconciliation runs and exports. Available storage providers and operations depend on deployment configuration.

The dashboard route is `/w/{workspaceSlug}/storage`. This page manages
workspace storage connections and objects; it is separate from the S3 source
connector, which reads a source bucket for ingestion. See the
[dashboard page and API map](/docs/dashboard-guide#workspace-page-and-api-map)
and [source connector reference](/docs/data-sources/connectors).

## Dataset metadata

Dataset APIs provide workspace-scoped dataset listing and retrieval, catalog metadata updates, version listing and lineage retrieval. A dataset record and its versions are metadata resources; they do not imply a particular physical storage layer or retention period.

## Storage connections and objects

The storage API is rooted at `/api/v1/workspaces/{workspace_id}/storage`.
Connection routes are beneath `/storage/connections`; current provider keys
are `minio`, `aws_s3` and `cloudflare_r2`. Creating a connection records its
configuration but does not prove that the bucket is reachable. Run the
connection test and review the returned health status.

Connection read/manage permissions and, when applicable, credential-use
permission are checked by the API. R2 requires a workspace credential;
connections may reference a workspace credential by ID, while other provider
settings can also come from operator configuration. Secret material is not
ordinary connector configuration. The API rejects unsupported providers,
invalid base prefixes, duplicate names and unreadable credentials.

Uploads can use direct or multipart operations. Follow the API schema for the required upload identifiers, part ordering and completion requirements. Do not assume a browser upload is complete until the API reports success.

Direct uploads use base64 request content and are capped at the lower of the
configured maximum upload size or 5 MiB. For larger objects, initialize a
multipart upload with its expected size, submit the required parts, then
complete it; cancel an abandoned upload rather than assuming it was removed.
Multipart completion verifies the expected size and requires uploaded-part
ETags. Workspace quota accounts for committed and reserved bytes.

The API provides object metadata, a secure download operation, a bounded
`/content` response and a `/stream` route. The `/content` route returns
`413` for objects larger than 5 MiB; use the approved download or streaming
route for larger objects. Stored content is checked against size and checksum
metadata before it is treated as verified.

## Exports and retention

Storage operations include export requests, retention policy preview,
activation and execution, reconciliation runs, and dataset-version
publication to a Gold layer. Review a retention preview before activating or
executing a policy. An active legal hold blocks object deletion; release a
hold only when authorized and after checking applicable retention rules.
These operations can affect stored data, so confirm the workspace, dataset,
version, destination and action before submission.

## Storage API reference

Routes use the `/api/v1/workspaces/{workspace_id}` prefix:

```text
GET    /storage/overview
GET    /storage/objects
GET    /storage/objects/{object_id}
POST   /storage/objects/{object_id}/download
GET    /storage/objects/{object_id}/content
GET    /storage/objects/{object_id}/stream
DELETE /storage/objects/{object_id}

GET    /storage/connections
POST   /storage/connections
GET    /storage/connections/{connection_id}
POST   /storage/connections/{connection_id}/test
PATCH  /storage/connections/{connection_id}
DELETE /storage/connections/{connection_id}

POST   /storage/uploads
POST   /storage/uploads/multipart
POST   /storage/uploads/{upload_id}/parts
POST   /storage/uploads/{upload_id}/complete
POST   /storage/uploads/{upload_id}/cancel

POST   /storage/retention-policies
GET    /storage/retention-policies
POST   /storage/retention-policies/{policy_id}/preview
POST   /storage/retention-policies/{policy_id}/activate
POST   /storage/retention-policies/{policy_id}/execute
POST   /storage/reconciliation-runs
GET    /storage/reconciliation-runs
POST   /storage/exports
GET    /storage/exports
POST   /storage/datasets/{dataset_id}/versions/{version_id}/publish-gold
```

Dataset routes use the same workspace prefix:

```text
GET   /datasets
GET   /datasets/{dataset_id}
PATCH /datasets/{dataset_id}/catalog
GET   /datasets/{dataset_id}/versions
GET   /datasets/{dataset_id}/lineage
```

The inventory names registered methods but does not include every request
field, response model, permission or precondition. Consult the deployment's
[OpenAPI reference](/docs/api) before writing a client or sending a
state-changing request.

## Safety and troubleshooting

- Treat storage and export endpoints as workspace-scoped and authorize every operation.
- Use approved connection credentials; never copy them into documentation or logs.
- If an upload or export fails, inspect the structured error and operation state before retrying. Repeated multipart requests may require reusing or cancelling the existing upload.
- Retention and deletion actions can be destructive. Confirm the target and policy before applying them.
- A `configured` connection is not necessarily healthy; run its test operation before depending on it.
- If an object cannot be deleted, check for active legal holds, dataset references and connection write access before retrying.

## Related documentation

- [Core concepts](/docs/concepts)
- [API reference](/docs/api)
- [API route guide](/docs/api-reference#processing-datasets-catalog-and-storage)
- [Dashboard guide](/docs/dashboard-guide#review-processing-and-data)
- [Catalog and lineage](/docs/catalog)
- [Pipeline lifecycle](/docs/pipelines)
