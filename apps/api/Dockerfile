FROM python:3.12.16-slim-trixie AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    UV_HTTP_TIMEOUT=120 \
    UV_CACHE_DIR=/tmp/uv-cache-app \
    HOME=/tmp

WORKDIR /workspace
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /uvx /bin/

COPY pyproject.toml uv.lock ./
COPY apps/api ./apps/api
COPY migrations ./migrations
COPY alembic.ini ./alembic.ini
COPY packages/shared ./packages/shared
COPY packages/schemas ./packages/schemas
COPY packages/authentication ./packages/authentication

RUN apt-get update \
    && apt-get upgrade --no-install-recommends -y \
    && apt-get install --no-install-recommends -y poppler-utils tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

RUN --mount=type=cache,target=/tmp/uv-cache-app \
    uv sync --locked --no-dev --package platform-api \
    && rm -f /bin/uv /bin/uvx

RUN addgroup --system app && adduser --system --ingroup app app \
    && install -d -o app -g app -m 0700 /workspace/data/raw /workspace/data/dagster /tmp/uv-cache-app
USER app

EXPOSE 8000
CMD ["/workspace/.venv/bin/python", "-m", "platform_api"]
