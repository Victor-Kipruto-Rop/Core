# Troubleshooting

## Port conflict

Stop the conflicting process or change `API_PORT`, `DASHBOARD_PORT`, `POSTGRES_PORT`, `REDIS_PORT`, `S3_PORT`, `S3_CONSOLE_PORT`, `QDRANT_PORT` or `QDRANT_GRPC_PORT` in `.env`.

## Database or Redis unavailable

Run `docker compose --profile infrastructure ps` and `docker compose --profile infrastructure logs postgres redis`. Wait for health checks before starting the full stack.

## MinIO unavailable

Inspect `docker compose --profile infrastructure logs minio`. Verify `S3_ACCESS_KEY` and `S3_SECRET_KEY` match Compose environment values.

## Qdrant unavailable

Inspect `docker compose --profile infrastructure logs qdrant` and verify port `6333` is available.

## Container rebuild

```bash
docker compose --profile full build --no-cache api dashboard
docker compose --profile full up -d --force-recreate
```
