# Backup and Restore Runbook

**Status: NOT VERIFIED.** A local PostgreSQL logical rehearsal verifies only the selected schema and synthetic records. It is not evidence of a complete Phase 15 recovery, retained production backups, or point-in-time recovery. The release gate remains open until every required store is independently validated.

## Backup inventory

For each backup, record its source, service/version, creation time, consistency point, encryption/key reference (never the key), retention, storage location, integrity checksum, and authorized owner. Cover PostgreSQL, cloud/object storage, Qdrant, configuration and credential-recovery procedures.

## Recovery coverage

| Scope | What to verify for release |
| --- | --- |
| PostgreSQL | Restore the chosen backup to a separate instance; verify migration revision, representative queries, workspace visibility, and audit records. Test point-in-time recovery separately if promised. |
| Object storage | Restore a manifest and sampled objects to an isolated destination; verify integrity, versions, metadata, encryption and read access. |
| Qdrant | Restore selected collections and compare expected point counts; verify representative retrieval and workspace filters. |
| Identity and configuration | Include the separate Keycloak PostgreSQL database and its consistent recovery point. Confirm realm/client settings, pre-existing synthetic identity, MFA, recovery and application membership in authorized staging. Realm JSON export alone is not a database/session backup. Never attach tokens, passwords, or keys to evidence. |
| Authentication sessions | Document and approve the recovery policy for Redis-backed dashboard sessions and identity-provider sessions. Test that a previously revoked synthetic session cannot return after restore, including when the identity-provider backup predates revocation. Prefer independent fresh sign-in until session continuity has been demonstrated. |
| Workers and queues | Validate idempotency and restart behavior before admitting queued work. Do not replay production deliveries in a restore rehearsal. |

## Safe restore validation

1. Obtain explicit owner authorization and identify the intended isolated restore target.
2. Confirm the target is disposable and cannot overwrite production or persistent developer data.
3. Restore using the service's approved backup mechanism; do not invent commands or disable access controls.
4. Verify schema/migration state, expected record/object/vector counts, checksums, permissions, and application reads.
5. Exercise a representative end-to-end workflow: fresh authenticated sign-in, existing workspace membership and restored synthetic object read, deny a foreign workspace and a previously revoked session. Record duration, data-loss window, and discrepancies.
6. Clean up only the named temporary resources after verification; preserve source backups.

Do not restore over a live service without a separately approved change and rollback plan. Ordinary reset operations must preserve persistent volumes.
