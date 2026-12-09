# ADR-024: Universal Storage and Publication

- Status: Accepted for Phase 08 implementation slice
- Context: Phase 08 requires one backend API and workspace-isolation boundary across
  local storage, MinIO, AWS S3 and Cloudflare R2 while preserving existing raw manifests.
- Decision: Use one typed S3-compatible provider settings and operation interface for
  MinIO, AWS S3 and R2. Store provider credentials only through workspace credentials.
  Create server-side workspace keys, checksum every object, persist metadata in
  PostgreSQL, and keep Bronze/Silver/Gold/quarantine as explicit storage layers.
- Consequences: Provider differences remain explicit in capabilities and live tests.
  AWS and R2 are not marked verified without authorized resources. Historical dataset
  versions use publication states and immutable object references.
- Limits: Backup restore, external provider live acceptance and broad visual/E2E
  evidence remain deployment and verification gates.
