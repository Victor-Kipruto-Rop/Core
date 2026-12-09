# ADR-025: Authenticated small downloads for private object storage

Status: Accepted for local Phase 08 implementation (2026-12-08)

## Context

The local MinIO service stays on the internal Compose network. Its signed URLs contain the internal `minio` hostname and cannot be used by a browser. Publishing MinIO on the frontend network would broaden its network access and was rejected by automatic approval review. The dashboard's existing API proxy only accepts JSON responses.

## Decision

The API exposes a workspace-authorized content route for registered, committed objects no larger than 5 MiB. It checks the registered byte count, bounds the actual object read, verifies its SHA-256 digest, and returns base64 content through the existing authenticated JSON proxy. The dashboard converts that response to a local download. For larger registered objects, a separate authenticated route streams chunks through the Next.js proxy. The API checks stored size and SHA-256 metadata before the first chunk. Signed URL generation rejects the internal MinIO endpoint instead of returning an unusable URL.

The object service remains on the internal network. Provider signed URLs remain available only when the endpoint is reachable by the client.

## Consequences

The small-file path has bounded memory use but base64 and JSON increase transfer size. The streaming path avoids buffering whole files, but full browser, cancellation, and interrupted-transfer tests remain outstanding. Access to objects still requires workspace permission. The small path checks downloaded bytes against the registered digest; the stream path checks provider metadata before transmission.
