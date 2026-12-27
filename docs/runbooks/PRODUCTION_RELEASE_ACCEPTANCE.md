# Phase 7: final Core release acceptance

**Release status: BLOCKED pending verification and owner approval.** This
runbook prepares a review-only release candidate. Neither opening a draft nor
running offline or local tests authorizes merging, provisioning, publishing
legal text, incurring provider cost, or production traffic.

## One reviewed source, one set of evidence

The preparation branches #69–#74 were independently developed from
`ffe6016d8aa75b667e6542bb2a18457f771843b3`. Review their exact changes together;
#72 and #73 change runtime behavior. This consolidated preparation branch
includes those six changes and final evidence controls. None of the six
sibling PRs needs to be independently merged if the consolidated tree is
subsequently approved instead. Their test totals are historical, not
combined release evidence. The earlier divergent #1 remains deferred and
is not part of this release.

At each approved candidate change record the full commit SHA and tree,
and rerun required gates against that one candidate. The five remaining real
Docker fixtures, all seven custom image builds/scans, hosted CI/Security/Docker
verification, the private staging deployment, and all actual downstream
staging acceptance remain mandatory. A skipped or unstarted job is not a
pass. Tests using native services are not Compose image evidence.

## Required independent evidence

| Gate in offline bundle | Evidence that must actually exist |
| --- | --- |
| scope_and_candidate | Approved pilot scope, exact source/tree, migration chain, targets and explicit exclusions; no hidden provider or real customer activity |
| docker_fixtures_and_quality | Fresh isolated required fixture suite, full backend coverage ≥70%, frontend/unit/browser/security gates on exact candidate; named real checks, not skipped counts |
| image_scans | Seven exact custom images, host architecture, scanned IDs/digests, CRITICAL policy passed, reviewed third-party artifacts; reference the build manifest |
| hosted_checks | Actual exact-revision CI, Security and Docker Build success, with recorded jobs/steps |
| isolated_staging | Approved distinct staging environment and exact running artifacts; TLS/private stores, readiness, ingress/egress and provider mail isolation |
| identity_workspace | Real OIDC registration, MFA, recovery, revocation, onboarding, invitations, RBAC, complete role-scoped page/route walk |
| providers_and_optional_ai | Authorized real scoped storage and negative tests; approved optional model access or explicitly documented out-of-scope AI, no-model onboarding and denied model features |
| workflows_operations_load | Actual versioned pipeline/worker/schedule, data quality and output checksums, monitoring alerts/logs/traces, bounded load and failure/recovery within agreed limits |
| backup_restore_rollback | Independent encrypted operational backup and fresh restore across required stores, identity/session behavior, workers and rollback rehearsal, measured RPO/RTO |
| legal_and_operating_approval | Owner/counsel-reviewed real production disclosures and legal publication/acceptance evidence, operational owner and support/incident/escalation process |
| exact_release_authorization | Explicit owner approval of exact revision, target, change window, rollback criteria, monitoring owner and any charges |

Each evidence artifact must be redacted, attributable, dated, and tied to the
exact reviewed revision and actual environment. No test fixture, empty report,
fabricated check or stale historical output can fulfill a gate.

## Customer and legal readiness

The repository's legal materials are explicitly not published or approved.
[Legal acceptance](../legal/LEGAL_ACCEPTANCE.md) also states that versioned
server-side legal acceptance is not implemented. Never mark this gate passed
or expose registration to real customers on the basis of the draft checkbox.
Obtain the owner's verified operator details, contacts and jurisdiction,
actual providers/regions/transfers and agreements, approved retention and
deletion/export procedures, reviewed published Privacy/Terms versions and
server-side binding to verified identity and version/hash. The
[legal review checklist](../legal/LEGAL_REVIEW_CHECKLIST.md) is still mandatory.
Review the actual deployed data-processing inventory; source code or local
synthetic provider tests do not establish live processing or compliance.
Security/support procedures, incident notification, escalation, access to
data and backups, and honest data source/AI limitations must be approved
before real customer onboarding. No invented launch date, service
availability, privacy claims, customer counts or provider relationships.

## Offline evidence bundle verification

Create a **private redacted evidence directory** outside the repository. Its
`release-evidence.json` must include the full reviewed `commit`, `tree`,
`environment: "production"`, a `gates` mapping with all eleven keys above,
and an `images` mapping containing `api`, `dashboard`, `worker`,
`scheduler`, `keycloak`, `minio`, `dagster-step-worker`. Each gate contains
`status` (only "passed" after independent verification), exact `commit`,
`tree`, a relative local evidence `file` and its full lowercase `sha256`.
Each image entry contains its reviewed source commit/tree, full
`image_id` (sha256: plus 64 hexadecimal digits), approved platform
(`linux/amd64` or `linux/arm64`), `critical_scan_status`, and a scan
evidence file/checksum. Include in evidence the tested runtime image
identities, digest/archive references and scan database and outcome.
Different stage/production build inputs or platforms require new scans
and deployment verification, not just equal source SHA.

For the dashboard image, `public_build_inputs` must contain the four exact
values `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_APP_ENV`,
`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_KEYCLOAK_ISSUER` matching the approved
production HTTPS origins and production environment label. Do not use a
private staging build for a public production domain. Verify runtime
network trust and actual served browser bundle, not only configuration.
The other two private staging smoke tools must use consistent approved
`.test` origins (`CORE_STAGE_API` and `CORE_STAGE_API_ORIGIN` same API),
and browser/server/container TLS trust separately.

From the exact reviewed checkout:
```bash
python scripts/verify-release-evidence.py --bundle /path/to/reviewed-evidence \
  --commit "$(git rev-parse HEAD)" --tree "$(git rev-parse HEAD^{tree})"
```

This offline validator rejects missing/failed/stale gates, missing or
wrong scan identities, staging dashboard build labels, and missing,
tampered, external or symlinked evidence files. A structural pass proves
only the schema and local evidence-file checksums; reviewers must verify
the actual evidence and explicit approval. It cannot validate GitHub
job status, identity of the approver, scan database, evidence semantics,
certificate trust, provider billing or production state from JSON alone.
It has no deploy/merge action. Never create dummy evidence to force a pass.

## Controlled launch and rollback

After the gate bundle and independent review, obtain explicit written
approval for the one exact build/configuration, deployment target and change
window. Confirm approved backup restoration point, service readiness,
actual deployed image IDs and migration compatibility. Deploy only those
approved artifacts, no unreviewed rebuilds; capture actual commit,
artifact and configuration identities. Run controlled synthetic production
smoke for auth/role and workspace isolation, critical input/output,
dependencies, monitoring, and error rates. Do not create real customer data
or make irreversible/account-billable transactions merely to prove a smoke.

Hold promotion if any required check fails. Roll back according to the
reviewed prior-compatible artifact and recovery plan; do not apply a
destructive down migration or overwrite a running store reflexively.
Record evidence and incident escalation, then verify all key service
paths and monitoring. The final release is not complete until monitored
production acceptance and approved customer scope are actually evidenced.
