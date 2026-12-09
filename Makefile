DAGSTER_HOME ?= $(HOME)/.local/share/core/dagster

.PHONY: help bootstrap install dev up down restart ps logs health lint format typecheck test test-unit test-integration build check clean reset db-migrate db-upgrade db-downgrade db-current db-history db-check db-seed permissions-seed worker scheduler test-auth test-authorization test-tenancy test-security test-e2e brand-check observability

help:
	@echo "Available targets:"
	@echo "  make bootstrap        Check tools and install dependencies"
	@echo "  make install          Install Python and pnpm dependencies"
	@echo "  make dev              Start infrastructure and application development services"
	@echo "  make up               Start infrastructure with Docker Compose"
	@echo "  make observability    Start the full stack, including monitoring services"
	@echo "  make down             Stop containers without removing volumes"
	@echo "  make restart          Restart the Docker Compose stack"
	@echo "  make ps               Show container status"
	@echo "  make logs             Follow container logs"
	@echo "  make health           Check backend health endpoints"
	@echo "  make lint             Run Python and frontend lint checks"
	@echo "  make format           Check formatting"
	@echo "  make typecheck        Run Python and frontend type checks"
	@echo "  make test             Run all tests"
	@echo "  make test-unit        Run backend and frontend unit tests"
	@echo "  make test-integration Run infrastructure integration tests"
	@echo "  make test-e2e         Run Playwright browser and accessibility tests"
	@echo "  make brand-check      Validate canonical Core branding assets and themes"
	@echo "  make worker           Start a Celery worker"
	@echo "  make scheduler        Start the Celery Beat schedule dispatcher"
	@echo "  make build            Build frontend and application images; validate Compose"
	@echo "  make check            Run lint, formatting, typecheck and tests"
	@echo "  make clean            Remove generated build artifacts, preserving volumes"
	@echo "  make reset            Destructive reset; requires explicit confirmation"

bootstrap:
	@bash scripts/check-prerequisites.sh
	@bash scripts/bootstrap.sh

install:
	uv sync
	pnpm install --frozen-lockfile

dev:
	@bash scripts/dev.sh

up:
	docker compose --profile infrastructure up -d

observability:
	docker compose --profile full up -d

down:
	docker compose --profile infrastructure --profile full down

restart:
	docker compose --profile full restart

ps:
	docker compose --profile infrastructure --profile full ps

logs:
	docker compose --profile infrastructure --profile full logs -f

health:
	@bash scripts/health-check.sh

lint:
	uv run ruff check .
	pnpm lint

format:
	uv run ruff format --check .
	pnpm --filter @platform/dashboard exec prettier --check "src/**/*.{ts,tsx,css,json}" "tests/**/*.{ts,tsx}" "*.ts" "*.json" "../../packages/ui/**/*.{ts,tsx,css,json}"

typecheck:
	uv run pyright
	pnpm typecheck

test:
	uv run pytest
	pnpm test

test-unit:
	uv run pytest apps/api/tests packages/shared/tests packages/schemas/tests tests/unit
	pnpm test

test-integration:
	bash scripts/test-integration-compose.sh

build:
	pnpm build
	docker compose config
	docker compose --profile full build api dashboard keycloak

check: lint format typecheck test

clean:
	@bash scripts/clean.sh

reset:
	@bash scripts/reset.sh

db-migrate:
	DATABASE_URL=$${DATABASE_URL:-postgresql://$${POSTGRES_USER:-data_platform}:$${POSTGRES_PASSWORD:-development-only}@$${POSTGRES_HOST:-127.0.0.1}:$${POSTGRES_PORT:-5432}/$${POSTGRES_DB:-data_platform}} uv run alembic revision --autogenerate -m "schema update"

db-upgrade:
	uv run alembic upgrade head

db-downgrade:
	uv run alembic downgrade -1

db-current:
	uv run alembic current

db-history:
	uv run alembic history

db-check:
	uv run alembic check

db-seed:
	uv run python -m platform_api.seed

worker:
	mkdir -p "$(DAGSTER_HOME)"
	DAGSTER_HOME="$(DAGSTER_HOME)" 	uv run celery -A platform_api.tasks.celery_app:celery_app worker --loglevel=info --pool=threads --concurrency=8

scheduler:
	mkdir -p "$(DAGSTER_HOME)"
	DAGSTER_HOME="$(DAGSTER_HOME)" uv run celery -A platform_api.tasks.celery_app:celery_app beat --loglevel=info

permissions-seed:
	uv run python -m platform_api.seed

test-auth:
	uv run pytest --no-cov apps/api/tests/test_auth.py apps/api/tests/test_invitations.py

test-authorization:
	uv run pytest --no-cov apps/api/tests/test_security_permissions.py apps/api/tests/test_workspace_access.py

test-tenancy:
	uv run pytest --no-cov apps/api/tests/test_workspace_access.py apps/api/tests/test_membership_lifecycle.py

test-security:
	uv run pytest --no-cov apps/api/tests/test_security_permissions.py apps/api/tests/test_membership_lifecycle.py

test-e2e:
	pnpm test:e2e

brand-check:
	pnpm --filter @platform/dashboard brand:check
