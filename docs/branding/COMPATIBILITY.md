# Compatibility boundaries

The rebrand changes presentation and display metadata, not the platform's
protocol, deployment or persistence identity. Renaming a stable identifier
can break callbacks, credentials, stored data, clients or local development.

| Boundary | Preserve |
| --- | --- |
| Keycloak realm and OIDC issuer path | `data-platform` |
| OIDC client IDs and API audience | `data-platform-dashboard`, `data-platform-api` |
| Compose service and image identifiers | Existing `api`, `dashboard`, `postgres`, `redis`, `minio`, `qdrant`, and worker names |
| Database, schema, bucket and object paths | Existing `data_platform`, `data-platform`, and configured storage paths |
| Environment variables and callback routes | Existing variable names, `/api/auth/*`, and versioned API paths |
| Persisted preferences and browser storage | Existing `next-themes` key, authentication theme/motion cookies and local-storage keys |
| Network ports and host bindings | Existing documented localhost ports and binding rules |

Human-facing values such as Keycloak realm display name, client display name,
API title/description, dashboard metadata, email header and sender display
name can use Core. Keep protocol values, usernames, resource names and
application contracts stable.

The SMTP sender address `no-reply@data-platform.local` remains a local
development address. It is not a production sender and does not establish a
Core production domain. Production DNS, sender authentication and email
reputation require an approved domain and operator-owned configuration.

The canonical manifest is presentation configuration only. It must not be used
to derive database names, API paths, OAuth client IDs or secret values.
