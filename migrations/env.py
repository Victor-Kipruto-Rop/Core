import asyncio
from logging.config import fileConfig
from typing import Literal

import platform_api.models  # noqa: F401
from alembic import context
from platform_api.database.base import Base
from platform_shared import get_settings
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config
from sqlalchemy.schema import SchemaItem

config = context.config
if config.config_file_name:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata
# Dagster owns these tables; Core migrations must not treat them as application schema.
DAGSTER_MANAGED_TABLES = frozenset(
    {
        "backfill_tags",
        "bulk_actions",
        "daemon_heartbeats",
        "instance_info",
        "kvs",
        "run_tags",
        "runs",
        "secondary_indexes",
        "snapshots",
    }
)


def include_object(
    obj: SchemaItem,
    name: str | None,
    type_: Literal[
        "schema",
        "table",
        "column",
        "index",
        "unique_constraint",
        "foreign_key_constraint",
    ],
    reflected: bool,
    compare_to: SchemaItem | None,
) -> bool:
    return not (type_ == "table" and name is not None and name in DAGSTER_MANAGED_TABLES)


def get_url() -> str:
    url = get_settings().resolved_database_url
    return (
        url
        if url.startswith("postgresql+asyncpg://")
        else url.replace("postgresql://", "postgresql+asyncpg://", 1)
    )


def run_migrations_offline() -> None:
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        transaction_per_migration=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        transaction_per_migration=True,
        compare_type=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    configuration = config.get_section(config.config_ini_section) or {}
    configuration["sqlalchemy.url"] = get_url()
    connectable = async_engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
