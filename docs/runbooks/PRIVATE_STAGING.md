# Phase 2: private Core staging preparation

This is a proposed single-host synthetic staging topology, **not a deployed
environment**. Issue #60 and the ordered release checklist #68 are the
acceptance records. Prepare templates before Phase 1 completes; do not start a
staging deployment until required fixtures, scans and hosted checks pass on
the reviewed artifact and the hosting environment is approved.

## Choose the target

Use a new dedicated Linux guest, separate from development, PesaGuard and
production. Check current RAM, disk, CPU/AVX, swap pressure and expected service
capacity; do not size the guest from historical laptop specifications. Approve
a single-host pilot initially, unless distributed orchestration is explicitly
in scope. Nothing here provisions DNS, certificates, compute, accounts or
paid resources.

For the private pilot use three distinct reserved `.test` names on private DNS
with trusted HTTPS certificates. Allow access only over the authorized private
network. The reverse proxy may reach API, dashboard and Keycloak on a private
network or loopback; it must sanitize forwarded headers. Make the identity
HTTPS endpoint resolve from the browser, API and dashboard containers and
trust its certificate in each. A public frontend cannot call a Docker-only
identity name; an HTTP internal issuer is also rejected by the dashboard in
staging.

## Render the public and identity inputs

From a clean reviewed checkout, with the following **example private names**
replaced by the actual approved private names if different:

```bash
umask 077
out=$(mktemp -d)
python scripts/render-private-staging.py \
  --dashboard https://dashboard.core.test \
  --api https://api.core.test \
  --identity https://id.core.test \
  --artifact realm > "$out/realm.json"
python scripts/render-private-staging.py \
  --dashboard https://dashboard.core.test \
  --api https://api.core.test \
  --identity https://id.core.test \
  --artifact environment > "$out/public-environment.json"
```

These are **review inputs, not a complete Compose deployment or secrets file**.
The renderer rejects non-HTTPS, public domains, URLs with credentials,
wildcards, paths or queries, and reused origins. It leaves the development
realm unchanged, restricts login to the dashboard's exact callback and logout
origins, retains PKCE and existing password/email policies, disables password
grants and implicit flow, and uses only an isolated Mailpit. Do not import into
an existing identity database; import into a fresh separate realm/DB. The
provider's existing recovery-flow and MFA configuration steps must still be
performed and verified. Realm rendering does not prove Keycloak startup,
routing or authentication.

Record the four public dashboard build arguments with the scanned image:
`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_APP_URL`,
`NEXT_PUBLIC_KEYCLOAK_ISSUER`. Runtime environment edits do not replace bundled
values. Rebuild and scan if those values or the target platform change.

## Gaps to close before the first deployment

The checked-in base and distributed Compose files are development runtime
manifests. A reviewer must approve a staging-specific configuration, using
the previous inputs and the actual deployment target.

| Area | Required implementation and evidence |
| --- | --- |
| Isolation | Unique Compose project, dedicated daemon/volumes, private DNS/TLS, no old containers/credentials/volumes. Inspect actual ingress and egress; do not expose databases, Redis, S3, Qdrant, SMTP, exporters or identity administration. |
| Identity | Replace `start-dev` with appropriate production-mode Keycloak configuration for the approved staging TLS topology; import the rendered realm and configure existing password recovery/recovery codes/MFA. Keep identity PostgreSQL separate. Test issuer discovery, callback, logout, invalid redirect, password grant rejection, and TLS from browser and server. |
| Secrets | Generate distinct random passwords/tokens, encryption key and API-key digest secret outside the repository. Use restricted files or a scoped secret store. No development defaults; no real provider keys. Do not print resolved environment JSON. |
| Database/broker/vector/storage | Apply migrations using the reviewed API image; verify schema, authenticated TCP sessions and least-privilege access. Use isolated Redis with authenticated access and deliberately separated broker/session configuration, Qdrant auth, private MinIO buckets or approved private storage. No anonymous bucket access. Ensure raw storage and orchestration mode agree. |
| Application | Run API, dashboard, worker and scheduler using approved scanned image IDs/digests and dashboard build inputs. Verify user IDs/nonroot where the image supports this, service readiness (not only liveness), worker connectivity and scheduler health. Distributed worker is only enabled if scoped and separately verified. |
| Mail/AI/egress | Allow only private synthetic Mailpit; no external SMTP relay, real recipients, AI keys, provider calls or outbound webhooks. Restrict network egress independently; empty environment strings alone are not network policy. Restrict source connectors to approved synthetic targets. |
| Observability | Do not expose telemetry publicly. Base host exporters mount host paths and cAdvisor accesses host Docker resources: use only on the dedicated guest after privilege review. Alertmanager currently has an empty/deferred receiver. Configure a private accepted test sink and prove firing/recovery without external messages. |
| Evidence | Record approved source SHA, exact scanned and running image IDs, platform, origins, topology, migration revision, redacted readiness, service resource limits, failed dependency behavior and firewall evidence; never disclose live secrets or auth codes. |

The setting `APP_ENV=staging` is required for this private pilot, not evidence
that production security requirements are satisfied. The application currently
enforces production-only AWS KMS, authenticated STARTTLS, HTTPS service
endpoints and secure configuration checks when `APP_ENV=production`. These
remain Phase 7/production gates; a private Mailpit/Fernet setup does not
satisfy them.

## Exit conditions

Only close #60 after a dedicated environment is approved, required Phase 1
evidence is complete, a reviewed staging-specific manifest has actually been
deployed, TLS and private service access work, dependency health/degradation
and mail/alert isolation are verified, and the evidence matches the scanned
release. Leave #60 open while provisioning, deployment or tests are blocked.
