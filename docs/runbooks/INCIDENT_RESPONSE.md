# Incident Response Runbook

**Status: IN_PROGRESS.** Validate contacts, escalation paths, and service-specific actions before operational use.

## Response

1. Detect and record the alert, time (UTC), affected services/workspaces, observed impact, and correlation identifiers. Do not copy secrets or request payloads into logs.
2. Assign an incident lead and severity; notify the responsible service/security owner using approved channels.
3. Preserve relevant logs, traces and state under access controls. Avoid destructive resets, broad data exports, or unapproved production changes.
4. Contain only with an authorized, reversible action. For suspected credential exposure, use the approved revocation/rotation process; never paste credentials into tickets or chat.
5. Restore service from known-good state using the [disaster recovery](./DISASTER_RECOVERY.md) and [backup/restore](./BACKUP_AND_RESTORE.md) procedures.
6. Verify authorization boundaries, data integrity, queue/workflow recovery and user-visible health before closure.
7. Record timeline, impact, root cause, evidence, corrective actions, owners and deadlines. Add regression tests and update runbooks.

This runbook does not define a production on-call roster or authorize credential rotation, data deletion, or infrastructure destruction.
