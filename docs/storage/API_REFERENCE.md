# Phase 08 storage API reference

All routes are under:

`/api/v1/workspaces/{workspace_id}/storage`

## Connections

- `GET /connections`
- `POST /connections`
- `GET /connections/{connection_id}`
- `PATCH /connections/{connection_id}`
- `DELETE /connections/{connection_id}`
- `POST /connections/{connection_id}/test`

## Objects and uploads

- `GET /objects`
- `GET /objects/{object_id}`
- `POST /objects/{object_id}/download`
- `DELETE /objects/{object_id}`
- `POST /uploads`
- `POST /uploads/multipart`
- `POST /uploads/{upload_id}/parts`
- `POST /uploads/{upload_id}/complete`
- `POST /uploads/{upload_id}/cancel`

## Operations

- `GET /overview`
- `GET /retention-policies`
- `POST /retention-policies`
- `POST /retention-policies/{policy_id}/preview`
- `POST /retention-policies/{policy_id}/activate`
- `GET /reconciliation-runs`
- `POST /reconciliation-runs`
- `GET /exports`
- `POST /exports`
- `POST /datasets/{dataset_id}/versions/{version_id}/publish-gold`
