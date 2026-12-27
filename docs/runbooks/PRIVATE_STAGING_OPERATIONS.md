# Phase 5: operational and performance acceptance

Issue #63 remains a release gate. The following private staging checklist
requires actual earlier gate evidence, a reviewed deployed artifact, an
approved capacity/availability target and isolated synthetic resources.
Local scheduler tests and processing benchmarks cannot prove distributed
worker dispatch, remote capacity or a service-level agreement.

## Schedule reliability semantics

A parameter, misfire policy, overlap policy or catch-up-limit edit on an
enabled schedule preserves its already-accountable next occurrence if timing
fields are unchanged, even when a full form sends the same cron/time window.
The scheduler applies the current policy and execution parameters to due
occurrences, including backlog. An actual cron/timezone/start/end change
reanchors to the next future occurrence. Intentional disabling clears the
cursor and skips queued occurrences with no assigned run; re-enabling begins
at a future occurrence, rather than replaying the pause period. Existing run
assignments are not cancelled by this action. Use explicit, approved
backfill where appropriate, not a hidden replay. A schedule ending during
an outage must never generate occurrences after the inclusive end date.
Overdue skips should count only newly persisted skips, including overlap
and intentional-disable cases.

### Required real scheduler arms

Use separate disposable schedules on one published synthetic pipeline with
Africa/Nairobi timezone and known UTC instants. Record the actual configured
cron, window, policies, pipeline version, run ID, task and attempt IDs,
occurrence status and timestamps. Do not test against an active customer
queue or modify the production clock.

- **Edit while Beat offline**: create an enabled schedule; pause only the
  dedicated staging scheduler; let several occurrences become due; edit only
  execution parameters (and separately send a full form with unchanged timing).
  Confirm the persisted cursor stays at the earliest due instant; resume Beat,
  verify skip/latest/bounded catch-up, duplicate dispatch protection and
  actual worker consumption. Make a separate explicit cron/timezone edit
  and verify future-only reanchor behavior.
- **Intentional pause**: disable a schedule while Beat remains running, wait
  beyond the normal cron interval, re-enable and verify only future occurrence
  is generated. Unsubmitted queued occurrences are skipped once; verify an
  already assigned synthetic run is not cancelled by the schedule toggle.
- **End during outage**: choose a window with a few known eligible slots,
  stop Beat until after the end, resume and test all three misfire policies.
  No out-of-window run may be created. The overflow/coalescing branch is
  tested locally without waiting thousands of real occurrences; do not
  accelerate or manipulate the clock of a live service to force it.
- **Failure and overlap**: exercise queue/skip/allow/cancel-previous separately,
  real queue dispatch, worker failure and bounded retry, recover stale runs,
  idempotent artifacts and persisted event/decision records. Restore staging
  services after each controlled fault; test run-state and Dagster status
  agreement, not just enqueue HTTP responses.

## End-to-end operational workflow

Use the exact synthetic fixture input from the provider or CSV acceptance.
Record expected input bytes/rows independently. Verify fresh source → raw
manifest → published version → actual worker execution → transformation and
quality gates → valid dataset/quarantine → lineage/catalog → authorized export.
Seed known invalid records to verify quarantine, and compare exact exported
rows/checksum with independent expectations. Check foreign workspace and
restricted-role denial and whether repeat delivery changes results. For
distributed topology, record separate producing/consuming worker IDs,
shared artifacts and checksum verification, not merely local execution.

Verify document ingestion, chunking, embeddings/index, scoped retrieval and
cited response/abstention with only approved synthetic content; model-disabled
workspaces must remain usable for non-AI services. Exercise permission
revocation and retry separately. Verify notifications, read/ack state, failed
delivery and recovery to private authorized sinks; correlate actual logs,
traces and persisted run state with the same synthetic request/run ID.
Alertmanager's base deferred receiver is not proof of notification delivery.
No third-party email, real provider or external webhook without authorization.

## Bounded read load (separate from worker/ingestion load)

Only after the staging environment is ready and the load window has been
approved, issue a disposable API key scoped **exactly** to
`workspace.read`, `datasets.read`, and `pipelines.read` for one dedicated
synthetic workspace. Use the actual approved HTTPS private `.test` API
origin and workspace UUID; configure these via a secure process environment
and trust the private TLS CA. Never paste the key into chat or logs.

| Environment | Value |
| --- | --- |
| `CORE_STAGE_LOAD_ACCEPTANCE` | `1` explicit opt-in |
| `CORE_STAGE_API_ORIGIN` | Actual HTTPS private API origin, without path |
| `CORE_STAGE_WORKSPACE_ID` | Dedicated synthetic workspace UUID |
| `CORE_STAGE_LOAD_KEY` | Disposable scoped key |
| `CORE_STAGE_CA_FILE` | Trusted private CA certificate file, if needed |

```bash
uv run --locked python scripts/private-staging-load.py
```

A preflight requires the API key principal, exact workspace and exact three
read permissions. Then the runner executes 30 mixed GETs at each fixed
concurrency (1, 3, 5), with inter-request pacing, a 5-second request timeout,
no retries or redirects and immediate stop of new work after a failed
response. It never submits a job or performs an external provider request.
Core updates API-key last-used metadata on authenticated reads, so this is
not a database-read-only operation. Use a dedicated test key and revoke it
after the exercise. Print only aggregate counts, latency and successful
requests/sec. The 90-request profile is a bounded read smoke, not a
throughput maximum or a production SLA. Record host and DB resource metrics
and check against the separately approved pilot acceptance thresholds;
also test real concurrent ingestion/worker load under independently bounded
scope. The unit tests use mocked HTTP transport only. No real staging
requests were made while preparing this runner.

## Local processing-only evidence (December 27)

At the proposed patch based on candidate ffe6016, the existing Phase 10
processing/metrics benchmark's helper was exercised for 10,000 and 100,000
synthetic rows, five samples per mode on the isolated cloud computer. Its
instrumented processing p95 was 0.0565 s and 1.1363 s respectively, peak
process RSS 505.4 and 589.3 MiB, 19 Celery metric series and no
workspace-specific metric labels. Both sampled sizes met the helper's
configured thresholds; the 100,000-row median wall overhead observation
was +20.34%, so do not interpret the isolated metric-write CPU estimate as
an end-to-end overhead guarantee. The million-row case, remote API,
actual worker topology, remote concurrent ingestion and failure recovery
were not benchmarked here.

Close #63 only when the real staged workflows, scheduling, observability,
bounded load and failure recovery evidence are complete.
