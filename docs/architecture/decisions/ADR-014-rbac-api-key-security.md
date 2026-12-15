# ADR-014: RBAC, API Keys and Credential Encryption

- Status: Accepted
- Context: Phase 03 requires workspace authorization, automation identity and encrypted credential metadata.
- Decision: Use database roles and permissions, workspace-scoped contexts, high-entropy API keys with HMAC digests, and Fernet envelope-style encrypted credential values.
- Alternatives: Hardcoded role checks; plaintext credential persistence.
- Consequences: Authorization is centralized and API credentials are never stored in plaintext.
- Constraints: API-key permissions are stored explicitly and must be a subset of the caller's permissions. API keys for service accounts are additionally intersected with active service-account permissions. Complete membership lifecycle, production external KMS, and live provider verification remain acceptance gates.
- Workspace lifecycle follow-up (2026-12-15): Suspended-workspace lifecycle
  requests may use the lifecycle context so authorized owners can inspect,
  restore, or delete a suspended workspace. These routes still require explicit
  workspace permissions (`workspace.read`, `workspace.update`, or
  `workspace.delete`), and mutations retain their separate owner checks.
