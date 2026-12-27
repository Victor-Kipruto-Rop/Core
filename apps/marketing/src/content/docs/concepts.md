---
slug: concepts
title: Core concepts
description: Understand how workspaces, source connectors, pipelines, runs, datasets, storage and knowledge bases relate in the current platform.
category: Getting Started
order: 2
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - workspace
  - connector
  - pipeline
  - dataset
  - lineage
  - knowledge base
---

This guide defines the resource names used throughout Core's dashboard and
API. It describes current application and API concepts, not a guarantee that
every optional worker, provider or external integration is configured in
every deployment.

## Workspace and access context

A workspace scopes members, source connections, pipelines, datasets,
knowledge bases and their related operations. Dashboard routes use a
workspace slug, for example `/w/{workspaceSlug}/pipelines`; API routes use a
workspace UUID, for example
`/api/v1/workspaces/{workspace_id}/pipelines`. The slug and UUID identify
the same workspace in different interfaces and are not interchangeable
without looking up the workspace.

An authenticated user or service principal must still pass workspace and
route-specific authorization. A workspace ID or visible navigation link
does not grant access. See [Security and access boundaries](/docs/security).

## Connector and data source

A **connector** is the registered implementation for a source type, such as
an HTTP API, database or file source. Connector metadata describes supported
configuration and operations.

A **data source** is a workspace-owned configured instance of a connector.
It can be tested, discovered, previewed or synchronized when its connector
supports that operation. A connector definition does not provision an
external account, create a credential or guarantee network reachability.
See the [source connector reference](/docs/data-sources/connectors).

## Pipeline, version and run

A **pipeline** holds a workflow definition with draft and published
versions. Validation checks a draft against supported pipeline rules;
publishing makes a version available for execution. A **pipeline run**
executes a published workflow and records its state, tasks, logs and metrics.

Pipeline run creation is asynchronous: the API returns `202 Accepted` when
the request is accepted. Continue to the run resource and inspect its state;
acceptance is not completion or success. Pipeline execution depends on
available workers, configured source/destination access and the operations
the workflow uses. See the [pipeline lifecycle](/docs/pipelines).

## Processing run

A **processing run** applies the supported processing operations and data
quality rules to submitted records. This is distinct from a pipeline run.
The current processing endpoint handles the request and returns after
processing completes; the pipeline endpoint queues execution for later.
Processing and rule limits and supported operations are documented in
[Processing records](/docs/processing) and
[Data quality and quarantine](/docs/data-quality).

## Dataset, version and catalog

A **dataset** is a registered data asset produced by an implemented
processing, ingestion or pipeline workflow. A **dataset version** describes
a particular registered snapshot with metadata such as schema, profile,
record counts, storage information and integrity/publication state where
available. Use version identifiers when comparing or exporting data.

The **catalog** provides dataset discovery, metadata, lineage,
classifications and glossary terms. It describes information recorded in
Core; it does not automatically infer changes made outside the platform or
turn a field classification into access control. See
[Data catalog and lineage](/docs/catalog).

## Storage connection, object and export

A **storage connection** describes a workspace's access to a configured
storage destination. A successful configuration does not prove that the
destination is reachable; test the connection.

A **storage object** is a stored resource with workspace-scoped metadata.
Uploads, object downloads, retention policies, legal holds, reconciliation
and dataset exports are separate operations with their own permissions and
limits. A **dataset export** creates a storage result from a dataset version;
it is not the same resource as a source connector or pipeline run. See
[Storage, datasets and exports](/docs/storage).

## Knowledge base, document and retrieval

A **knowledge base** stores indexing configuration and workspace-scoped
document/index metadata. A **document** is associated with a stored object
and can have indexing jobs and access grants. Retrieval searches indexed
content using configured embedding/vector services and applies document
access filters.

Generated answers are a separate optional capability layered on retrieval;
they require configured language-model dependencies and do not replace
source verification or authorization. See
[Retrieval and knowledge bases](/docs/rag).

## Monitoring and health

**Workspace monitoring** summarizes recorded runs, data-source/storage
checks and, when configured, log/trace data. **Platform monitoring** reports
operator telemetry from infrastructure backends and is limited to authorized
platform administrators. Neither is the same as a run's own state. The API
health and readiness endpoints report process/dependency status, not whether
every optional data workflow will succeed. See
[Monitoring runs and service health](/docs/monitoring).

## Resource relationships

```text
Workspace
├── Data sources ── connector test / discovery / preview / sync
├── Pipelines ── draft → published version → asynchronous runs
│                                  └── tasks, logs and metrics
├── Processing runs ── records → dataset registration and quality results
├── Datasets ── versions → catalog metadata, profile and recorded lineage
│               └── storage/export operations
├── Storage ── connections, objects, uploads, retention and legal holds
└── Knowledge bases ── stored documents → indexing jobs → retrieval
```

The diagram shows current resource relationships, not an execution
guarantee, universal lineage coverage or complete deployment topology.

## Related documentation

- [Getting started](/docs/getting-started)
- [Dashboard guide](/docs/dashboard-guide)
- [Source connectors](/docs/data-sources/connectors)
- [Pipeline lifecycle](/docs/pipelines)
- [Processing records](/docs/processing)
- [Storage, datasets and exports](/docs/storage)
- [Retrieval and knowledge bases](/docs/rag)
- [API routes and reference](/docs/api-reference)
