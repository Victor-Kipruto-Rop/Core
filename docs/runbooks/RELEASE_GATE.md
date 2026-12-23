# Core release gate

This checklist does not authorize a deployment, destructive action, provider call, or real notification. Close each gate with dated evidence for the same reviewed candidate.

| Gate | Required evidence |
| --- | --- |
| Candidate review | Identify the exact base and candidate revisions. Resolve or explicitly defer overlapping PRs; document omitted functionality and confirm migration order. |
| Local regression | Record exact test commands and outcomes; distinguish isolated fixtures from real integrations. |
| Hosted verification | Required CI, security, and Docker workflows run successfully on the exact candidate. A workflow that did not start does not pass. |
| Authenticated staging | Validate sign-in, MFA, recovery, expiry, and workspace authorization using approved non-production identities and endpoints. |
| Provider and worker integration | Verify only approved providers and message destinations in staging. Record actual outcomes, including failure, idempotency, and queued work handling. |
| Migration and recovery | Run forward migrations and the approved recovery rehearsal for each required data store. A local PostgreSQL logical restore alone is not a release sign-off. See [backup and restore](BACKUP_AND_RESTORE.md). |
| Release authorization | Obtain approval for the artifact, environment, change window, monitoring owner, and [recovery plan](DISASTER_RECOVERY.md). Verify user-visible health and authorization boundaries before calling the release complete. |

For failed or unavailable checks, capture the blocker and owner without changing required checks, weakening access controls, or treating an absence of evidence as success.
