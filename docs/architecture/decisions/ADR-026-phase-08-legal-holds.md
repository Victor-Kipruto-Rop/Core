# ADR-026: Core-managed object legal holds

Status: Accepted for local Phase 08 implementation (2026-12-08)

## Context

Core offers object deletion to storage managers. The Phase 08 brief requires an explicit hold state, reason, audit trail, authorized management, and enforcement during deletion. Provider-native immutability and legal retention periods have not been configured or approved.

## Decision

Core stores each hold as a workspace-scoped record linked to an object. Only the owner and administrator system roles receive `storage.holds.manage`. They may place a hold with a reason, review its history, and release it with a reason. Placement and release create audit events without copying reason text into the audit summary.

The delete path locks the object row, checks for any active hold, and refuses provider deletion while one exists. Hold placement locks the same object row, which orders placement and deletion transactions. The hold table uses a foreign key that restricts physical object-row removal. Existing retention-policy restrictions remain in effect.

## Consequences and limits

This is application-level deletion control. It does not configure S3 Object Lock, MinIO object locking, provider version retention, WORM, backup immutability, or a legal obligation decision. Workspace/account deletion flows and backup retention must be reviewed separately before those paths can be considered hold-aware. Hold release is a privileged action with a durable reason and audit event.
