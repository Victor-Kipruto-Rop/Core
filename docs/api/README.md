# API documentation

OpenAPI is available at `/docs` and `/openapi.json`.

## Resource endpoints

- Workspaces: list, create, retrieve and update.
- Connectors: list and retrieve registry metadata.
- Data sources: workspace-scoped list, create, retrieve, update and soft-delete.
- Pipelines: workspace-scoped list, create, retrieve and update.
- Pipeline versions: list, create and retrieve immutable metadata definitions.
- Pipeline run history: list, retrieve and list tasks.
- Dataset metadata and versions: retrieve registered metadata.
- Audit logs: workspace-scoped append-only retrieval.

All mutations and responses use workspace context where applicable. Standard success envelopes include `data` and request `meta`. Standard errors include `error.code`, `error.message`, `error.details` and `meta.request_id`.
