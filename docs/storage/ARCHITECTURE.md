# Phase 08 storage architecture

Core uses PostgreSQL for storage metadata and object providers for payload bytes.
The API builds workspace-scoped keys and never accepts a client workspace prefix.

## Implemented layers

- Bronze: connector ingestion batches.
- Silver: valid processing output, including Parquet publication.
- Gold: authorized curation copies of committed dataset versions.
- Quarantine: invalid processing records.
- Exports: JSONL, CSV and Parquet export objects.
- Temporary: multipart and short-lived upload objects.

## Persistence

Storage connections, objects, upload sessions and parts, quota reservations,
retention policies, reconciliation runs and exports are stored in PostgreSQL.
Existing raw manifests remain readable through their recorded backend.

## Providers

MinIO, AWS S3 and Cloudflare R2 share the S3-compatible operation interface.
Credentials are resolved only through workspace credentials. Provider endpoint
validation rejects unsafe or incomplete configurations. Live verification is
required for each provider; only the local MinIO and S3 protocol slice are
verified in this environment.
