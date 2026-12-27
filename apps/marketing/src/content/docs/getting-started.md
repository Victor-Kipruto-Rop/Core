---
slug: getting-started
title: Getting started with Core
description: A practical orientation to the current Core workspace, connector, pipeline and dataset workflows.
category: Getting Started
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - quickstart
  - workspace
  - pipeline
  - dashboard
  - first steps
---

Core brings source connections, pipeline configuration, processing, storage and data discovery into one platform. This guide describes the concepts and entry points available in the current release; connector availability depends on the deployed environment.

## Before you begin

- Use a Core deployment and an account authorized for the workspace you need.
- Ask the deployment operator which connectors and storage backends are enabled.
- Keep credentials in the platform's credential fields. Never put passwords, API keys or connection strings in pipeline text or shared documentation.
- Use the deployment's own OpenAPI schema for exact API request shapes.

## A first workflow

1. **Sign in and select a workspace.** The dashboard origin and identity
   provider are deployment-specific. Workspaces scope the platform's
   resources and access.
2. **Review the connector registry.** The current built-in connectors include
   PostgreSQL, MySQL, MongoDB, REST API, GraphQL, CSV, JSON, Excel, Parquet,
   PDF, S3-compatible storage, RSS, inbound webhooks and Google Drive. The
   registry describes implementations; it does not prove that provider
   credentials or network access are configured.
3. **Create and test a data source.** Configure non-secret fields according
   to the connector schema. Add secrets through the protected credential
   inputs, then test the connection and use discovery or preview where
   supported.
4. **Draft a pipeline.** Create a workspace-scoped pipeline or instantiate an
   available template. Save the draft and make sure its data-source references
   belong to the intended workspace.
5. **Validate and publish.** Resolve validation errors, then publish the
   pipeline definition as a version. Use the dashboard's version history when
   you need to compare or restore a definition.
6. **Start and monitor a run.** A run request is asynchronous. Follow its
   status, task results, logs and metrics; an accepted request is not proof of
   successful completion.
7. **Review output data.** Inspect dataset versions, catalog metadata,
   processing quality results and any quarantined records before relying on
   the output downstream.

The precise screens and available operations can vary by workspace permissions and deployment configuration. The list above is an orientation, not a promise that every external source or destination is enabled.

The current dashboard and API do not expose a separate project resource in
this workflow. Organize work through workspaces, data sources, pipelines and
datasets instead. Read the [dashboard guide](/docs/dashboard-guide) for
screen-by-screen navigation and operational limits.

## What this guide does not provide

There is no published public subscription catalog or checkout flow. A separately distributable Python SDK is not published. Do not follow third-party setup steps as if they were Core-supported installation instructions.

## Where to go next

- [Understand Core concepts](/docs/concepts)
- [Navigate the dashboard](/docs/dashboard-guide)
- [Browse supported source connectors](/docs/data-sources/connectors)
- [Configure and run pipelines](/docs/pipelines)
- [Browse audited API route families](/docs/api-reference)
- [Open the deployment API reference](/docs/api)
