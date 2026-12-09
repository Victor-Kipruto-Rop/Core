# Phase 08 storage architecture audit

Status: IN_PROGRESS. This audit records repository behavior observed on 2026-12-08; it is not a Phase 08 completion claim.

The initial Phase 08 slice now adds `apps/api/src/platform_api/storage/keys.py`, an S3 raw destination and backend-aware manifest verification. The gap inventory below remains the completion baseline; these additions cover only the Bronze ingestion path.

## Existing capabilities

| Area | Evidence | Actual behavior |
| --- | --- | --- |
| Raw persistence | `apps/api/src/platform_api/connectors/storage.py` | `LocalRawObjectStore` writes private files under a configured root, uses a temporary file and atomic rename, verifies existing content, and returns a SHA-256 checksum. |
| Ingestion ordering | `apps/api/src/platform_api/connectors/runtime.py`, `persist_batch` | Raw bytes are written before the manifest, batch, and checkpoint are committed. An object may be orphaned if the database transaction fails after the write. |
| Raw metadata | `apps/api/src/platform_api/models/ingestion.py`, `RawObjectManifest` | Workspace, source, run, key, backend, byte count, checksum, and record count are stored in PostgreSQL. |
| Dataset metadata | `apps/api/src/platform_api/models/dataset.py` | Datasets and numbered versions exist, but versions have no immutable publication state, manifest, provider reference, or object-level integrity record. |
| Processing outputs | `apps/api/src/platform_api/api/v1/endpoints/processing.py` | The API can write valid and quarantined JSON to the local raw store, create a dataset version, and record an audit event. It accepts records in the request body; it does not read Bronze objects or write Parquet. |
| S3 source adapter | `apps/api/src/platform_api/connectors/cloud.py` | An S3 connector can test and read a source bucket. This is a source adapter, not the destination store for ingested or processed output. |
| Credential encryption | `apps/api/src/platform_api/core/credential_crypto.py`, `apps/api/src/platform_api/connectors/runtime.py` | Workspace credentials are decrypted at runtime for connector use. There is no dedicated storage-connection credential lifecycle. |
| Authorization | `apps/api/src/platform_api/core/workspace_context.py` | Workspace permission checks exist for API routes. No storage-specific permissions or object-level service interface exist. |
| Frontend | `apps/dashboard/src/features/datasets/` | Dataset listing and details use real API metadata. No storage management, object browser, upload queue, or retention interface exists. |
| Infrastructure | `docker-compose.yml`, `docs/implementation/MINIO_IMAGE_ASSESSMENT.md` | Compose runs a localhost-bound MinIO service built from pinned official source, with a persistent volume and internal network. Seven in-network integration tests pass, including MinIO and the raw S3 adapter. |

## Architectural inconsistencies and technical debt

1. The implementation tracker now labels Phase 07 **Completed** and its processing models, migration, runtime, and API route exist. Phase 08 still needs end-to-end verification that Silver and quarantine publication work with its new object-store seam.
2. Raw object keys use `{workspace_id}/{source_id}/{digest}.json`, while processing outputs use `processing/{workspace_id}/{run_id}/...`. Neither is the proposed Bronze/Silver/Gold hierarchy. Existing objects must remain readable; migration must be explicit.
3. `IngestionBatch.payload` stores full extracted records in PostgreSQL. The Phase 08 requirement to keep large payloads in object storage conflicts with this existing behavior. Removing the column or changing reads requires a separately verified migration and compatibility plan.
4. A processing run marks a dataset ready and commits a version after writing local JSON; object existence and a version manifest are not transactionally verified at publication. On database failure, output files may remain orphaned.
5. The existing `DatasetVersion` row is numbered but not protected against later mutation by a database constraint or publication protocol.
6. The S3 source adapter accepts an endpoint and credentials, but its client creation is not a storage write interface. Reusing it as a destination would blur source and output authorization.
7. The Phase 05 raw store was local-only and the API/worker Compose services had no shared persistent raw-data mount. The initial Phase 08 slice adds a shared named `raw-data` volume and a non-root writable mount path; image and cross-container write verification passed.
8. The current coverage gate is below 70%. Local MinIO integration now passes; AWS and R2 remain unverified.
9. The initial S3 raw adapter uses one platform-wide bucket and static backend credentials. It does not preserve a separate connection reference on each manifest, so endpoint changes require a location migration plan. AWS IAM and BYOS are not yet implemented.

## Missing Phase 08 capabilities

- Typed destination provider interface and registry for MinIO, AWS S3, and Cloudflare R2; capability reporting and provider-specific validation.
- Workspace storage connections, encrypted credential references, safe endpoint validation, provider tests, migration and rotation.
- Metadata tables for managed objects, upload sessions, immutable dataset publication manifests, quota reservations, retention policies, exports, migrations, and reconciliation.
- Server-built workspace keys; authorized upload/download/list operations; multipart flow; integrity checks; quota and retention enforcement.
- Real Bronze, Silver, Gold, quarantine, Parquet and partition publication integrated with ingestion, orchestration, and processing.
- Worker jobs, observability, audit coverage, backup/restore procedure, dashboard interfaces, and live provider verification.

## Required migrations and compatibility

- Add new storage metadata alongside current `raw_object_manifests`, `datasets`, and `dataset_versions`; do not overwrite existing keys or rewrite versions in place.
- Use a forward migration for new tables and constraints. Backfill only after a dry-run inventory and an isolated restore test.
- Keep the Phase 05 raw write → manifest/batch/checkpoint order intact until an equivalent protocol has real integration and failure-injection proof.
- Preserve existing local data and named volumes. Provider migration needs a separately authorized, resumable copy and verification process.

## Security and integration risks

- Client-supplied prefixes can cross workspace boundaries unless keys are constructed server-side and every metadata query includes workspace scope.
- S3-compatible endpoint configuration can become SSRF or credential exfiltration. Require HTTPS for cloud endpoints, restrict self-hosted endpoints, and never forward credentials to arbitrary hosts.
- Presigned URLs can bypass normal API authorization until expiry. Bound scope and lifetime, avoid logging URLs, and record generation events.
- Retention and deletion must respect legal holds, active versions, and concurrent writes; no destructive sweep should run from a default development command.
- Object-store writes and PostgreSQL commits are not atomic. Publication needs an explicit pending/committed state, checksum-verified manifest, idempotency key, and reconciliation of orphaned or missing objects.

## Initial implementation decisions

- Keep one storage seam in `apps/api`; the existing local raw store remains the compatibility adapter until a real S3 destination passes its contract tests.
- Use opaque workspace identifiers and server-built keys for new objects. Continue reading legacy keys where their metadata records point to them.
- Keep provider credentials in backend-only configuration or encrypted workspace credential records; never return them through the dashboard API.
- Treat the `minio`, `aws_s3`, and `cloudflare_r2` names as separate configurations over a shared S3 protocol implementation, with truthful capability flags and independent live verification.
- Keep Phase 08 **IN_PROGRESS** until every acceptance criterion has real evidence. Local MinIO is verified from the pinned official source build; AWS S3, R2, and end-to-end Phase 07 publication integration remain blockers.
