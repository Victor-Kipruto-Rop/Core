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

Staging and production startup reject debug mode, development PostgreSQL and object-storage credentials, insecure `DATABASE_URL` passwords, and local or wildcard CORS origins. Staging additionally requires HTTPS API, dashboard, identity-provider, and browser CORS origins; a 32-character API-key digest secret; and configured Fernet or AWS KMS credential encryption. Production requires HTTPS service endpoints, authenticated STARTTLS email, and AWS KMS credential encryption.

Set these values in the deployment secret manager; do not copy development credentials from `.env.example`. The staging checks validate configuration shape, not remote service availability or deployment-specific access policies. Keep database and object-storage endpoints on trusted internal networks or protect them with TLS.
