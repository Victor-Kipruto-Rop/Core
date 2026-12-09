# Platform API

The API uses FastAPI, async SQLAlchemy and Alembic.

## Development

```bash
uv sync --locked --all-packages
uv run alembic upgrade head
uv run python -m platform_api.seed
uv run python -m platform_api
uv run celery -A platform_api.tasks.celery_app:celery_app worker --loglevel=info
```

The seed command is restricted to non-production environments.

## Database

PostgreSQL is the authoritative metadata store. Redis is used for task transport and cache infrastructure. Celery workers execute real infrastructure diagnostics; pipeline execution remains deferred.
