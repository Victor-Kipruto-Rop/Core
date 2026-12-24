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

## Local infrastructure verification while hosted runners are unavailable

The optional `scripts/verify-release-fixtures.sh` runner uses a dedicated Linux
Docker VM, never the normal developer or production daemon. It checks the
reviewed commit, refuses a dirty checkout or an existing `.env`, requires the
local engine label `core.environment=release-fixtures`, and refuses an engine
with any pre-existing containers or volumes. Set the label only when creating
a **new dedicated VM**, not by relabeling a running environment. It starts only
six synthetic fixture services (PostgreSQL, Redis, MySQL, MongoDB, MinIO and
Qdrant) with generated loopback ports and credentials; it runs migrations,
schema consistency and the entire backend test suite. It stops only its
uniquely named project and preserves fixture volumes for review. Use a fresh
guest for repeated runs until the operator has explicitly approved cleanup.

From the fresh checkout of the approved candidate, run:

```bash
bash scripts/verify-release-fixtures.sh --isolated-vm "$(git rev-parse HEAD)"
```

Record the exact commit and results. Do not use the development or production
VPS. This helper does not replace the required hosted CI, image scans, staging
identity and provider tests, or the release approval gate. It has not yet been
run against Docker in the cloud sandbox; the daemon and required OS features
are unavailable there.

## Container build and scan coverage

The Docker Build workflow must build and inspect each custom image configured
by the base and distributed Compose files: API, dashboard, background worker,
scheduler, Keycloak (including the Maven recovery-provider build), MinIO and
distributed Dagster step worker. It records local image IDs and applies the
existing critical-vulnerability failure policy to every named custom image.
The distributed configuration uses a synthetic bucket name for configuration
and build only. No services are started by this workflow. Verify the deployed
third-party image digests and applicable vulnerability scans separately in
the selected staging topology; a green custom-image workflow is not that
evidence.

The fixture runner's Dagster shared I/O test checks storage interoperability
and checksum validation; it does not launch separate Dagster steps. Record
actual worker and scheduler execution in staging independently.
