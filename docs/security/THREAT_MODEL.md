# Core Threat Model

**Status: IN_PROGRESS.** This model records assets and trust boundaries for Phase 15 validation; listed controls are requirements unless separately supported by verification evidence.

## Assets

- User identities, OIDC sessions, API keys, service credentials and encryption keys.
- Workspace membership, roles, permissions and workspace-owned metadata.
- Source data, uploaded files, object-storage objects, catalog metadata and audit records.
- Embeddings, vector indexes, retrieval results, prompts, model output and provider usage.
- PostgreSQL, Redis, Qdrant, workers, orchestration, monitoring and backup data.

## Actors and trust boundaries

- Anonymous internet clients and authenticated users with differing workspace roles.
- Workspace administrators and platform operators.
- External identity, storage, embedding, LLM and notification providers.
- API/dashboard boundary, worker/service boundary, and internal data-service network.
- CI and dependency registries.

## Threats and required controls

| Threat | Boundary / impact | Required mitigations and verification |
|---|---|---|
| Stolen/forged session or API key | Client to API; account/workspace takeover | Signed claims, expiry/revocation, secure cookies, rate limits, permission checks, negative tests |
| Cross-workspace IDOR or stale membership | API to database/storage/vector/cache | Resolve active membership; scope every read/write; recheck revocation; cross-tenant integration tests |
| Malicious URL, upload or user content | API/worker to network/filesystem/browser | SSRF and path controls, content limits, safe parsing, output sanitization, CSP and security headers |
| Secret exposure or backup theft | CI/operator/storage boundary | Secret scanning, encryption/key management, redaction, retention, access-controlled backups |
| Prompt injection or unauthorized retrieval | RAG/provider boundary | Permission-filtered retrieval, read-only query constraints, explicit external-consent checks, bounded tools and context |
| Provider/network compromise or outage | External service boundary | Least privilege, timeouts/limits, consent, error isolation, cancellation and recovery tests |
| Dependency/image compromise | Build and deployment boundary | Lockfiles, dependency/image scanning, SBOM, non-root images and mandatory CI gates |
| Service failure or corrupted recovery | Data/worker/monitoring boundary | Isolated failure drills, idempotency, tested backups/restores, measured RTO/RPO |

## Evidence status

Existing authentication, RBAC, service-boundary and Phase 01–14 diagrams are architecture references, not proof that every control passes. The Phase 15 security audit and test report track evidence and blockers. Do not infer production readiness from this threat model.
