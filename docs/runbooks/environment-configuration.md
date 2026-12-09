# Environment configuration

Copy `.env.example` to `.env`. `.env` is ignored and must never contain production secrets.

Use browser-visible `NEXT_PUBLIC_*` values only for non-secret configuration. All backend credentials remain server-side.

`POSTGRES_HOST`, `REDIS_HOST`, `S3_ENDPOINT_URL` and `QDRANT_URL` use container hostnames inside Docker Compose. Browser and host clients use `localhost` URLs and configurable host ports.

Production startup rejects debug mode, default PostgreSQL and MinIO credentials, insecure `DATABASE_URL` passwords and local or wildcard CORS origins. Keep the database and object-storage URLs on trusted internal networks or protect them with TLS in deployments beyond local Compose.
