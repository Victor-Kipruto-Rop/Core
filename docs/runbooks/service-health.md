# Service health

```bash
make health
docker compose ps
```

Backend endpoints:

- `/health` reports general application status.
- `/health/live` confirms that the process is alive.
- `/health/ready` runs a PostgreSQL `SELECT 1`, authenticated Redis PING, MinIO readiness probe and Qdrant health probe. It returns HTTP 503 with dependency details if any check fails.

Each dependency status includes its health state and a concise failure detail. A degraded readiness response does not imply that the process is dead.

The MinIO and Qdrant probes establish service availability. Run `make test-integration` against local infrastructure to verify authenticated MinIO object operations and Qdrant create, query and delete operations. These tests refuse non-local endpoints and remove their temporary resources.
