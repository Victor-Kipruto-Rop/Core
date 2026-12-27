---
slug: rag
title: Retrieval and knowledge bases
description: Configure knowledge bases, index stored documents, retrieve source evidence and understand the optional conversation-generation API.
category: AI and Retrieval
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - RAG
  - retrieval
  - knowledge base
  - embeddings
  - vector
  - Qdrant
---

Core provides workspace-scoped knowledge-base, indexing, retrieval and
conversation APIs. Their presence does not mean that a model provider, vector
service or worker is configured in every deployment. Use the deployment's
OpenAPI schema to confirm the exact contract before building an integration.

## Dashboard entry points

The workspace knowledge-base list is `/w/{workspaceSlug}/knowledge-bases`;
individual knowledge-base details use
`/w/{workspaceSlug}/knowledge-bases/{knowledgeBaseId}`. The AI playground is
at `/w/{workspaceSlug}/rag`. The dashboard lets authorized users manage
knowledge bases, inspect documents and indexing jobs, run retrieval, and
manage the published playground workflows. See the
[dashboard guide](/docs/dashboard-guide#use-knowledge-bases-and-the-ai-playground)
for workspace navigation.

## Knowledge-base setup

Knowledge-base routes are rooted at
`/api/v1/workspaces/{workspace_id}/knowledge-bases`. The API supports create,
list, read, update and delete operations. Creation records the embedding
provider/model/dimension and chunking settings, and creates the corresponding
vector collection. Current provider values are `openai` and `ollama`.

The creation contract includes a name, provider, model and vector dimension;
chunk size, overlap, strategy and semantic threshold have defaults and
validation bounds. An OpenAI embedding provider requires explicit
authorization for external data processing. Do not select or enable an
external provider until the workspace owner and deployment operator approve
that data flow and configure the required service credentials.

Core rejects duplicate knowledge-base names in a workspace, invalid chunk
overlap and unsupported values. Model migrations are separate asynchronous
operations; wait for an active migration to finish before changing settings,
indexing, or deleting the knowledge base.

## Store and index documents

Indexing operates on a stored workspace object. Upload or otherwise register
the object through the supported storage workflow first, then submit its
`storage_object_id` to:

```text
POST /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/index
```

The request is queued and returns `202 Accepted` with a job identifier and
status. It is not evidence that indexing completed. Follow the job and
document resources:

```text
GET    /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/documents
GET    /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/jobs
GET    /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/documents/{document_id}/chunks
POST   /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/jobs/{job_id}/retry
POST   /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/jobs/{job_id}/cancel
DELETE /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/documents/{document_id}
```

The current index endpoint rejects source objects larger than 20 MiB.
Indexing depends on an available worker, readable storage content, a supported
extractor, the configured embedding service and Qdrant. Check the job's
status and sanitized error type rather than treating a queued request as
ready. A failed job can be retried only when its current state allows it.

Document listing, chunks, search results and job visibility are filtered by
document access. Owners and appropriately authorized workspace members can
manage document access using the per-document grants endpoint. A retrieved
chunk or source excerpt does not itself grant permission to access the
underlying document.

## Search a single knowledge base

The knowledge-base search endpoint is:

```text
POST /api/v1/workspaces/{workspace_id}/knowledge-bases/{kb_id}/search
```

Its request accepts a query, `top_k` (1–50, default 10), an optional document
ID and a score threshold from 0 to 1. Search requires an active knowledge
base, an authorized embedding provider, a reachable vector service and
workspace access. Results are filtered against the caller's document grants
and current document version.

## Search across knowledge bases

The retrieval endpoint is:

```text
POST /api/v1/workspaces/{workspace_id}/rag/retrieve
```

The request requires a non-empty query (up to 4,000 characters) and between
1 and 20 unique knowledge-base IDs. `strategy` may be `semantic`, `keyword`
or `hybrid` (default `hybrid`); `top_k` is 1–50 (default 10), and the
optional semantic minimum score is between 0 and 1. The response returns
`items`, each containing a citation ID, text, score and source metadata.

Semantic and hybrid modes need an authorized query-embedding service. If
external embedding is not authorized, use an allowed keyword strategy or
request an explicit configuration decision; do not bypass the policy.

## Conversation and generated answers

Conversation routes create and list the current user's conversations, read
their turns, and accept a new turn:

```text
POST /api/v1/workspaces/{workspace_id}/rag/conversations
GET  /api/v1/workspaces/{workspace_id}/rag/conversations
GET  /api/v1/workspaces/{workspace_id}/rag/conversations/{conversation_id}
POST /api/v1/workspaces/{workspace_id}/rag/conversations/{conversation_id}/turns
POST /api/v1/workspaces/{workspace_id}/rag/conversations/{conversation_id}/turns/stream
```

Conversations are owned by the creating workspace member; membership and
ownership are checked when reading or adding turns. A generated answer
requires an explicitly configured language-model provider and model in
addition to retrieval dependencies. Provider availability, external data
authorization and model behavior are deployment-specific. The API records
retrieval evidence and citations with completed turns; inspect those sources
before relying on an answer. Generated text is not an authorization decision
or a substitute for checking the source material.

The `analytical-query` endpoint is a separate dataset operation. It runs a
validated analytical query against the latest committed, verified dataset
snapshot; it is not free-form SQL or a knowledge-base search interface.

## AI playground: prompts, evaluations and model comparisons

The AI playground API is rooted at
`/api/v1/workspaces/{workspace_id}/rag`. It includes:

```text
GET    /prompt-templates
POST   /prompt-templates
PUT    /prompt-templates/{template_id}
DELETE /prompt-templates/{template_id}

GET    /evaluation-sets
POST   /evaluation-sets
PUT    /evaluation-sets/{evaluation_set_id}
DELETE /evaluation-sets/{evaluation_set_id}
POST   /evaluation-sets/{evaluation_set_id}/runs
GET    /evaluation-sets/{evaluation_set_id}/runs

GET    /models
POST   /model-comparisons
GET    /model-comparisons
```

Prompt templates are workspace resources and can be selected by ID when
submitting a conversation turn or model comparison. Evaluation sets store
retrieval cases with expected document IDs; a run computes retrieval metrics
such as precision@k, recall@k and reciprocal rank. Evaluation runs execute
their retrieval during the request and persist results; they require an
authorized workspace update permission and accessible knowledge bases.

The models endpoint reports models configured by the operator. A comparison
request must select between two and four unique models from that configured
set. The operation retrieves shared evidence and records a result per model;
results can be completed, partial or failed, and generation can abstain when
evidence is insufficient. Model-comparison routes do not provide access to
arbitrary provider names or enable an unconfigured hosted model. External
content authorization and provider availability are checked by the API.

## Limits, usage and maintenance

Knowledge-base routes also expose:

```text
GET  /{kb_id}/usage
GET  /{kb_id}/index-stats
PUT  /{kb_id}/quota
GET  /{kb_id}/snapshots
POST /{kb_id}/snapshots
POST /{kb_id}/snapshots/{snapshot_id}/restore
GET  /{kb_id}/model-migrations
POST /{kb_id}/model-migrations
GET  /{kb_id}/documents/{document_id}/grants
PUT  /{kb_id}/documents/{document_id}/grants
```

These operations have their own permissions and can affect stored vectors
or embedding usage. Quota changes require the additional workspace
member-management permission. Snapshot creation is rejected while indexing
jobs are active. Review the current request schema and workspace policy
before changing quotas, restoring snapshots or starting model migrations.
List and job endpoints return bounded result counts; use the OpenAPI
contract rather than assuming unbounded pagination.

## Troubleshooting

- **Knowledge base cannot be created:** check workspace permission, unique
  name, provider/model settings, dimension and external-processing
  authorization.
- **Index job stays pending:** verify worker/queue availability; a successful
  `202` only means the request was accepted.
- **Indexing fails:** inspect the job status and `error_type`, source object
  size, storage access, extractor support, embedding authorization and Qdrant
  health.
- **Search returns no items:** confirm indexing completed, the knowledge
  base is active, the query strategy is supported and the caller can access
  the indexed documents.
- **Conversation answer is unavailable:** verify both embedding/retrieval and
  language-model configuration; they are distinct dependencies.
- **A result is not visible to a user:** review document grants and workspace
  authorization rather than weakening filters.

## Related documentation

- [Core concepts](/docs/concepts)
- [Storage, datasets and exports](/docs/storage)
- [Security and access boundaries](/docs/security)
- [Monitoring runs and service health](/docs/monitoring)
- [API routes and reference](/docs/api-reference)
- [Deployment OpenAPI reference](/docs/api)
