---
slug: catalog
title: Data catalog and lineage
description: Find workspace datasets, inspect versions and recorded lineage, review field classifications, and maintain linked glossary terms.
category: Storage and Data
order: 2
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - catalog
  - dataset
  - lineage
  - classification
  - glossary
  - profile
---

The workspace catalog describes datasets that have been registered in Core.
It brings together dataset metadata, versions, profiles, reviewed field
classifications, glossary terms and recorded lineage. A catalog entry is
metadata about a resource; it is not a guarantee that every external
transformation or physical storage object is represented.

## Dashboard pages

Open **Data catalog** at `/w/{workspaceSlug}/data-catalog`. Field
classifications are reviewed from the dataset schema; glossary management is
at `/w/{workspaceSlug}/data-catalog/glossary`. Dataset detail pages are
`/w/{workspaceSlug}/datasets/{datasetId}`.

The visible navigation requires the relevant read permission, and metadata
changes require separate write access. See the
[dashboard page and API map](/docs/dashboard-guide#workspace-page-and-api-map)
for the current page locations and
[security guidance](/docs/security#workspace-authorization-and-permissions) for access
boundaries.

## Find a dataset and inspect its versions

The dataset APIs are workspace-scoped:

```text
GET   /api/v1/workspaces/{workspace_id}/datasets
GET   /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}
PATCH /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}/catalog
GET   /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}/versions
GET   /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}/lineage
```

Use the dataset list to locate registered assets, then inspect the dataset
detail and version history. Version metadata can include the schema, profile,
storage layer, checksum, record count and publication/integrity state; exact
fields depend on the deployed response model. For object location and export
operations, see [Storage, datasets and exports](/docs/storage).

## Review field classifications

The classification routes are:

```text
GET /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}/classifications
PUT /api/v1/workspaces/{workspace_id}/datasets/{dataset_id}/classifications
```

The current classification values are `public`, `internal`, `confidential`
and `restricted`. Core may return a suggested classification based on a field
name; it is a suggestion, not an access-control decision or an automatic
policy. A reviewer must verify the field, select an accepted value and save
the review. The update route rejects a field that is not present in the
dataset schema and requires dataset update permission.

The classification endpoint records review metadata, including the reviewer
and review timestamp. Use audit logs where you need to investigate who made a
change; see [Security and access boundaries](/docs/security).

## Maintain glossary terms

Glossary routes are below
`/api/v1/workspaces/{workspace_id}/glossary-terms`:

```text
GET    /api/v1/workspaces/{workspace_id}/glossary-terms
POST   /api/v1/workspaces/{workspace_id}/glossary-terms
PATCH  /api/v1/workspaces/{workspace_id}/glossary-terms/{term_id}
DELETE /api/v1/workspaces/{workspace_id}/glossary-terms/{term_id}
```

Terms have a name and definition and can optionally reference a dataset and
field. A field link requires a dataset link, and the field must exist in the
dataset schema. The list operation supports workspace-scoped search and
dataset filtering; its current default page size is 25 with a maximum of
100. Refer to OpenAPI for the exact query and response contract.

Only add terms and definitions your organization is authorized to maintain.
Do not use the glossary to store credentials, personal records or other
unstructured sensitive values.

## Interpret lineage carefully

Dataset lineage reflects relationships recorded by Core during implemented
operations. It may not include external transformations, manual object-store
changes or systems that did not publish lineage information. Before using
lineage for impact analysis, compare it with the source pipeline, dataset
version and the actual operation history.

## Troubleshooting

- **Dataset is missing:** confirm the selected workspace and verify that a
  processing, pipeline or import operation completed and registered output.
- **Version details differ:** compare version identifiers and schema/profile
  metadata; a dataset can have multiple versions.
- **Classification cannot be saved:** confirm the field exists in the current
  dataset schema and that you have dataset update permission.
- **Glossary field link is rejected:** select the corresponding dataset first
  and use an existing field name from its schema.
- **Lineage looks incomplete:** verify the producing workflow records lineage;
  the catalog does not infer every external relationship.

## Related documentation

- [Dashboard guide](/docs/dashboard-guide#review-processing-and-data)
- [Storage, datasets and exports](/docs/storage)
- [Pipeline lifecycle](/docs/pipelines)
- [Data quality and quarantine](/docs/data-quality)
- [API routes and reference](/docs/api-reference#processing-datasets-catalog-and-storage)
- [Deployment OpenAPI reference](/docs/api)
