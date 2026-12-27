# Environment configuration

## Keycloak identity deletion client

Set `KEYCLOAK_DELETION_CLIENT_ID` and a generated
`KEYCLOAK_DELETION_CLIENT_SECRET` in the backend deployment secret store, then
run `uv run python infrastructure/keycloak/configure_identity_deletion.py` with
Keycloak administrator credentials available only for setup. Configure the
same deletion client variables for the API and worker. The script creates or
updates a confidential service-account client with `manage-users` and disables
browser/password grants. Run the database migration before allowing account
deletion, and run the Celery worker and beat scheduler. Never expose the client
secret to the dashboard or a `NEXT_PUBLIC_` variable. The API returns 503
without changing the account when this client is unconfigured. Monitor
`identity_deletion_jobs` rows with `status = 'retry'` and their error codes;
the worker retries with backoff. See [flow 81](../../flowcharts/81-account-deletion.md).

Copy `.env.example` to `.env`. `.env` is ignored and must never contain production secrets.

Use browser-visible `NEXT_PUBLIC_*` values only for non-secret configuration. All backend credentials remain server-side.

`POSTGRES_HOST`, `REDIS_HOST`, `S3_ENDPOINT_URL` and `QDRANT_URL` use container hostnames inside Docker Compose. Browser and host clients use `localhost` URLs and configurable host ports.

Production startup rejects debug mode, default PostgreSQL and MinIO credentials, insecure `DATABASE_URL` passwords and local or wildcard CORS origins. Keep the database and object-storage URLs on trusted internal networks or protect them with TLS in deployments beyond local Compose.

## Shared service settings and public authentication origins

Compose API, worker, scheduler and distributed Dagster step-worker processes
load the same backing-service and security configuration. Container-specific
overrides for externally managed services are `DATABASE_URL_DOCKER`,
`REDIS_URL_DOCKER`, `QDRANT_URL_DOCKER`, `S3_ENDPOINT_URL_DOCKER`, and
`SMTP_HOST_DOCKER`; the dashboard session store can be selected separately via
`DASHBOARD_REDIS_URL_DOCKER`. Defaults are development-only internal services.
Configure an isolated broker, dashboard sessions, identity realm, storage,
database and credentials for each remote environment. Do not reuse the
production environment from staging.

The browser-facing identity issuer and dashboard origin must be explicit HTTPS
URLs for staging and production. Server `APP_ENV`, rather than a public
browser build label, governs loopback HTTP exceptions. Mutating proxy and
session endpoints fail closed if the origin is missing or unrelated.
Dashboard logout deletes only the current Core session and returns a
no-store 303 redirect using the **public** identity issuer, not its private
server URL; the dashboard fetch path receives the same trusted logout URL as
JSON and navigates in the browser instead of following cross-origin fetch redirects. Provider-side logout and MFA still require live authenticated
staging verification.

The checked-in full Compose configuration includes development-only service
defaults (including Keycloak start-dev) and is not itself a production
deployment manifest. Render and review configuration with non-secret
synthetic values first; never paste resolved real secrets into logs or issues.
