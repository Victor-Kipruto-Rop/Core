# Phase 6: recovery rehearsal and rollback acceptance

Issue #64 remains a mandatory release gate. No deployment, production backup
access, source-store modification or production restoration is authorized here.
Complete the earlier phases and approve target topology, retention, RPO/RTO
and isolated test resources before the actual staging drill.

## Executable local synthetic rehearsal

From a fresh checkout with no `.env`, using the locked Python dependencies
and trusted local PostgreSQL and Qdrant binaries of the selected test
versions, run:

```bash
uv run --locked python -m pytest -q tests/unit/test_recovery_artifacts.py --no-cov
uv run --locked python scripts/rehearse-local-recovery.py \
  --isolated-synthetic \
  --pg-bin /path/to/postgresql/bin \
  --qdrant-bin /path/to/qdrant
```

The paths must identify trusted installed binaries, not data directories.
The runner creates its own restricted temporary directory and distinct new
loopback source/target service processes; no supplied service URL, database,
collection, persistent volume or existing backup is opened. It uses
random synthetic credentials for the local database and vector API. It
migrates the test database, loads the ordinary non-production security
catalog and seeds fixture workspaces, synthetic identity/membership,
ingestion run, actual Core raw batch and manifest.

It creates a genuine PostgreSQL logical dump and Qdrant collection
snapshot, copies the raw batch bytes, individually encrypts each artifact
using an ephemeral Fernet key and records its ciphertext checksum. It
does not use a production encryption or backup key and does not persist the
temporary encryption key. The test then inserts separate synthetic markers
after each backup. The vector fixture includes own/foreign workspace
payloads. It stops each source and restores only the encrypted artifacts
into newly initialized replacements, not into the source. The recovery
path verifies:

- Ciphertext checksum and tampered authenticated-encryption rejection.
- Restored application schema/migration revision, exact batch payload,
  manifest relation/byte checksum and run record counts.
- Restored application identity and real Core workspace authorization
  using a synthetic principal, including foreign workspace denial.
- Exact collection point count, vector and payload, workspace filter, and
  absence of the post-backup vector point.
- Absence of the post-backup database and file markers.

The script outputs only fixed status fields and timings; its disposable
fixtures, temporary decrypted data, process logs and encrypted files are
cleaned up when the rehearsal exits. It is not an off-account backup
system or a retained recovery artifact. This is a local, quiescent
synthetic fixture, not a coordinated live distributed consistency point.
The synthetic principal does not establish OIDC login or identity-provider
recovery. Local file restoration is not S3/MinIO recovery. Timing is a
local logical-recovery observation, not an agreed operational RTO/RPO.

## Required real multi-store staging backup

1. Approve an isolated source and a separate fresh recovery target;
   identify service/image versions, project/volume identities, access,
   namespace/buckets, key custodians and rollback/promotion owner. Do not
   replace running source volumes. Record the agreed restore policy,
   consistency cut, backup retention and recovery point/time objectives.
2. Control writes safely on staging to establish a known consistent cut.
   Finish or quiesce in-flight synthetic writes and prevent new dispatch
   until the cut is recorded. Record source revision, schema, actual run
   completion, workspace/principal links and expected object/vector IDs,
   ordinary/foreign marker data and checksums. Record an independent
   post-cut marker after backups. Do not infer cross-store consistency
   from independent timestamps on a busy live service.
3. Back up application PostgreSQL and the **actual separate Keycloak
   PostgreSQL instance** at the controlled point. Include required realm,
   user/MFA state, roles, permissions and reference links. Protect
   credentials and backup encryption keys with approved independent
   access control and retention; validate key retrieval without exposing
   secret material. If point-in-time recovery is promised, separately
   verify physical backup/WAL coverage and actual time-target restoration.
4. Back up private raw/object storage with exact object keys, versions,
   metadata and content hashes, and required indexed document/vector
   collection snapshots with exact IDs, payload/workspace metadata and
   version associations. Keep archive manifests protected; transfer
   independently to the approved encrypted backup target and verify
   checksums and restore-read access before signoff.
5. Decide explicitly which Redis state is restored. Do not blindly restore
   old session or queue state. Prefer a fresh isolated **session** store
   and invalidate/revoke restored identity-provider sessions as appropriate
   before admitting traffic; verify pre-cut and previously revoked
   sessions cannot return after identity recovery. Recover queue/runtime
   metadata under the approved delivery policy; don't replay old
   production deliveries. If a prior Redis-backed session is expected
   to survive, first prove revocation continuity and safe expiry.
6. Restore into fresh isolated replacement stores. Check matching migration
   state, exact linked database identities, expected raw object bytes and
   independent checksums, document/version metadata, vector retrieval and
   workspace isolation. Test denied foreign access with real authenticated
   synthetic accounts. Verify post-cut markers absent, fresh login and
   MFA, prior revoked session denied, source credential references and
   required decryption functionality under approved keys. Never report
   complete recovery from one store.
7. Resume synthetic workers and queues only after verifying no duplicate
   processing, run idempotency, expected state and read/write behavior.
   Confirm alerts reach the approved private sink when dependencies
   degrade and recover. Record each restore interval and actual data
   loss against the agreed RPO/RTO, not simply the wall clock of a
   local fixture.
8. Rehearse rollback from one reviewed staging release to the prior
   compatible artifact without destroying source backups. Check migration
   compatibility explicitly; additive schema may permit an old binary,
   destructive/incompatible migration needs a separately approved
   recovery plan. Verify exact running artifacts and readiness,
   authenticated read paths, representative workflow, alerts and
   rollback criteria. Keep evidence, do not trigger production traffic.

Close #64 from the actual isolated restore/recovery/rollback evidence only.
The existing [backup and restore](BACKUP_AND_RESTORE.md) and
[disaster recovery](DISASTER_RECOVERY.md) runbooks remain the production
control framework; this local script does not replace them.

### Legacy migration chain

The legacy reconciliation adds seven migrations after `6f2a4c8d1b3e`.
Test on an isolated, populated pilot clone before any release, not only an empty
database. Include existing workspace owner permission grants and active,
suspended and foreign project creator controls. At `f0e1d2c3b4a5`, seed
synthetic projects before upgrading to `b1c2d3e4f5a6`; verify three environments
per project and a grant only for an active creator in the same workspace.
The `ae17f6a8b9c0` downgrade deliberately retains existing
`workspace.delete` and `workspace.transfer_ownership` permissions and grants:
the revision cannot distinguish pre-existing rows from rows it inserted.
A disposable downgrade test does not establish operational rollback. Restore a
verified pre-upgrade backup to fresh isolated stores instead.
