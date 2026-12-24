# Disaster Recovery Runbook

**Status: NOT VERIFIED.** This runbook is a safe framework; recovery objectives and restore procedures require owner approval and isolated validation.

## Before an incident

1. Maintain approved, access-controlled backups for PostgreSQL, object storage, Qdrant, configuration and required credential-recovery material.
2. Record backup cadence, retention, encryption/key ownership, integrity checks, and restore dependencies.
3. Set service-specific recovery time objective (RTO) and recovery point objective (RPO) with the service owner.
4. Test restoration into an isolated environment and retain timestamps, checksums, service versions and results.

## Recovery

1. Declare the incident and assign an incident lead; follow [incident response](./INCIDENT_RESPONSE.md).
2. Identify affected services and the last known consistent backup/checkpoint. Preserve evidence and avoid destructive cleanup.
3. Restore dependencies into an isolated recovery environment; verify schema/migrations, object/vector counts, checksums and access controls.
4. Validate application, worker and end-to-end workflows before any owner-approved traffic change.
5. Record actual data-loss window and recovery duration against approved RPO/RTO.
6. Resume queued work only after idempotency and duplicate handling are verified.

No production recovery is authorized by this document. Never delete persistent volumes or overwrite live data as a routine reset.
