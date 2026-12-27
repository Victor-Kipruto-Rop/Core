"""Restore synthetic Core data into fresh local PostgreSQL, files and Qdrant stores.

No existing service URL, data directory, backup, cloud provider or production credential is used.
"""

import argparse
import asyncio
import hashlib
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from cryptography.fernet import Fernet, InvalidToken

ROOT = Path(__file__).resolve().parents[1]
COLLECTION = "core_recovery_fixture"
RECORDS = [{"id": "before-1", "amount": 100}, {"id": "before-2", "amount": 250}]
ISSUER = "https://identity.core.test/realms/data-platform"


def require(condition: object, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def fresh_port() -> int:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def seal(cipher: Fernet, content: bytes, destination: Path) -> str:
    encrypted = cipher.encrypt(content)
    with destination.open("xb") as handle:
        handle.write(encrypted)
    return digest(encrypted)


def unseal(cipher: Fernet, source: Path, expected: str) -> bytes:
    encrypted = source.read_bytes()
    require(digest(encrypted) == expected, "Encrypted artifact checksum mismatch")
    return cipher.decrypt(encrypted)


def command(args: list[str], env: dict[str, str], log: Path) -> None:
    with log.open("ab") as output:
        subprocess.run(  # noqa: S603 - explicit trusted local binaries; no shell
            args,
            check=True,
            env=env,
            cwd=ROOT,
            stdout=output,
            stderr=subprocess.STDOUT,
            timeout=180,
        )


@contextmanager
def postgres(pg: Path, folder: Path, base: dict[str, str]) -> Iterator[tuple[dict[str, str], str]]:
    folder.mkdir(mode=0o700)
    port = fresh_port()
    password = secrets.token_hex(24)
    password_file = folder / "password"
    password_file.write_text(password + "\n")
    data = folder / "data"
    log = folder / "postgres.log"
    env = {
        **base,
        "PGHOST": "127.0.0.1",
        "PGPORT": str(port),
        "PGUSER": "core_fixture",
        "PGPASSWORD": password,
        "PGDATABASE": "core_fixture",
    }
    url = f"postgresql://core_fixture:{password}@127.0.0.1:{port}/core_fixture"
    command(
        [
            str(pg / "initdb"),
            "-D",
            str(data),
            "-U",
            "core_fixture",
            "--no-locale",
            "-E",
            "UTF8",
            "--auth-host=scram-sha-256",
            "--auth-local=scram-sha-256",
            f"--pwfile={password_file}",
        ],
        env,
        log,
    )
    password_file.unlink()
    try:
        command(
            [
                str(pg / "pg_ctl"),
                "-D",
                str(data),
                "-l",
                str(log),
                "-o",
                f"-h 127.0.0.1 -p {port} -c unix_socket_directories='' -c shared_buffers=32MB",
                "-w",
                "start",
            ],
            env,
            log,
        )
        command([str(pg / "createdb"), "core_fixture"], env, log)
        yield env, url
    finally:
        if (data / "postmaster.pid").exists():
            command([str(pg / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"], env, log)


@contextmanager
def qdrant(
    binary: Path, folder: Path, base: dict[str, str], snapshot: Path | None = None
) -> Iterator[httpx.Client]:
    folder.mkdir(mode=0o700)
    port, grpc = fresh_port(), fresh_port()
    while grpc == port:
        grpc = fresh_port()
    key = secrets.token_hex(24)
    env = {
        **base,
        "QDRANT__SERVICE__HOST": "127.0.0.1",
        "QDRANT__SERVICE__HTTP_PORT": str(port),
        "QDRANT__SERVICE__GRPC_PORT": str(grpc),
        "QDRANT__SERVICE__API_KEY": key,
        "QDRANT__STORAGE__STORAGE_PATH": str(folder / "storage"),
        "QDRANT__STORAGE__SNAPSHOTS_PATH": str(folder / "snapshots"),
    }
    args = [str(binary), "--disable-telemetry"]
    if snapshot is not None:
        args += ["--snapshot", f"{snapshot}:{COLLECTION}"]
    with (folder / "qdrant.log").open("wb") as log:
        process = subprocess.Popen(  # noqa: S603 - trusted local binary, no shell
            args, cwd=folder, env=env, stdout=log, stderr=subprocess.STDOUT
        )
        try:
            with httpx.Client(
                base_url=f"http://127.0.0.1:{port}",
                headers={"api-key": key},
                timeout=15,
                trust_env=False,
                follow_redirects=False,
            ) as client:
                for _ in range(120):
                    require(process.poll() is None, "Fresh Qdrant exited")
                    try:
                        if client.get("/collections").status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    time.sleep(0.25)
                else:
                    raise RuntimeError("Fresh Qdrant did not become ready")
                require(
                    client.get(
                        "/collections", headers={"api-key": "invalid-fixture-key"}
                    ).status_code
                    in {401, 403},
                    "Fresh vector server did not require its synthetic key",
                )
                yield client
        finally:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


def qcall(client: httpx.Client, method: str, route: str, body: Any = None) -> Any:
    response = client.request(method, route, json=body)
    require(response.is_success, "Local vector operation failed")
    return response.json()["result"]


async def seed(url: str, raw: Path) -> dict[str, Any]:
    from platform_api.connectors.base import ConnectorResult
    from platform_api.connectors.runtime import persist_batch
    from platform_api.models.connector import Connector, DataSource
    from platform_api.models.core import User, Workspace, WorkspaceMembership
    from platform_api.models.ingestion import IngestionBatch, IngestionRun, RawObjectManifest
    from sqlalchemy import select, text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(
        url.replace("postgresql://", "postgresql+asyncpg://"), poolclass=NullPool
    )
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as session:
            workspace = Workspace(id=uuid4(), name="Recovery Fixture", slug="core-recovery-fixture")
            foreign = Workspace(id=uuid4(), name="Foreign Fixture", slug="core-recovery-foreign")
            user = User(
                id=uuid4(),
                external_identity_id="synthetic-subject",
                identity_issuer=ISSUER,
                email="recovery@core.test",
                display_name="Synthetic recovery",
                email_verified=True,
            )
            connector = Connector(
                id=uuid4(),
                key="recovery-fixture",
                name="Synthetic",
                category="file",
                status="implemented",
            )
            session.add_all([workspace, foreign, user, connector])
            await session.flush()
            source = DataSource(
                id=uuid4(),
                workspace_id=workspace.id,
                connector_id=connector.id,
                name="Synthetic source",
                status="active",
            )
            membership = WorkspaceMembership(
                id=uuid4(),
                workspace_id=workspace.id,
                user_id=user.id,
                role="owner",
                status="active",
                joined_at=datetime.now(UTC),
            )
            session.add_all([source, membership])
            await session.flush()
            run = IngestionRun(
                id=uuid4(),
                workspace_id=workspace.id,
                data_source_id=source.id,
                mode="full_refresh",
                status="succeeded",
            )
            session.add(run)
            await session.flush()
            await persist_batch(
                session, workspace.id, source, run, "synthetic", ConnectorResult(tuple(RECORDS))
            )
            manifest = (await session.scalars(select(RawObjectManifest))).one()
            batch = (await session.scalars(select(IngestionBatch))).one()
            content = (raw / manifest.object_key).read_bytes()
            require(
                digest(content) == manifest.checksum_sha256 and json.loads(content) == RECORDS,
                "Source object or manifest mismatch",
            )
            return {
                "workspace": workspace.id,
                "foreign": foreign.id,
                "user": user.id,
                "source": source.id,
                "run": run.id,
                "batch": batch.id,
                "manifest": manifest.id,
                "object_key": manifest.object_key,
                "checksum": manifest.checksum_sha256,
                "byte_size": manifest.byte_size,
                "revision": await session.scalar(text("SELECT version_num FROM alembic_version")),
            }
    finally:
        await engine.dispose()


async def verify_database(url: str, raw: Path, fixture: dict[str, Any]) -> None:
    from fastapi import HTTPException, Request
    from platform_api.connectors.storage import LocalRawObjectStore
    from platform_api.core.auth import Principal
    from platform_api.core.workspace_context import get_workspace_context
    from platform_api.models.core import User, Workspace
    from platform_api.models.ingestion import IngestionBatch, IngestionRun, RawObjectManifest
    from sqlalchemy import select, text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(
        url.replace("postgresql://", "postgresql+asyncpg://"), poolclass=NullPool
    )
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as session:
            batch = await session.get(IngestionBatch, fixture["batch"])
            manifest = await session.get(RawObjectManifest, fixture["manifest"])
            run = await session.get(IngestionRun, fixture["run"])
            user = await session.get(User, fixture["user"])
            require(
                batch is not None
                and batch.payload == RECORDS
                and batch.raw_manifest_id == fixture["manifest"],
                "Restored batch mismatch",
            )
            require(
                manifest is not None
                and manifest.workspace_id == fixture["workspace"]
                and manifest.checksum_sha256 == fixture["checksum"]
                and manifest.byte_size == fixture["byte_size"],
                "Restored manifest mismatch",
            )
            require(
                run is not None and run.records_extracted == 2 and run.batches_written == 1,
                "Restored run mismatch",
            )
            require(
                user is not None and user.email_verified and user.identity_issuer == ISSUER,
                "Restored application identity mismatch",
            )
            require(
                await session.scalar(
                    select(Workspace).where(Workspace.slug == "core-recovery-after")
                )
                is None,
                "Post-backup database marker unexpectedly restored",
            )
            require(
                await LocalRawObjectStore(raw).verify(fixture["object_key"], fixture["checksum"]),
                "Restored object checksum failed",
            )
            require(
                not (raw / "after-marker.json").exists(), "Post-backup object unexpectedly restored"
            )
            require(
                await session.scalar(text("SELECT version_num FROM alembic_version"))
                == fixture["revision"]
                and fixture["revision"] is not None,
                "Restored migration revision mismatch",
            )
            principal = Principal(
                str(fixture["user"]),
                "user",
                "synthetic-subject",
                ISSUER,
                "recovery@core.test",
                "Synthetic recovery",
                email_verified=True,
            )
            request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
            own = await get_workspace_context(fixture["workspace"], request, principal, session)
            require("workspace.read" in own.permissions, "Restored workspace permission absent")
            try:
                await get_workspace_context(fixture["foreign"], request, principal, session)
            except HTTPException as exc:
                require(exc.status_code == 403, "Foreign denial unexpected")
            else:
                raise RuntimeError("Foreign workspace was accessible")
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--isolated-synthetic", action="store_true", required=True)
    parser.add_argument("--pg-bin", required=True, type=Path)
    parser.add_argument("--qdrant-bin", required=True, type=Path)
    args = parser.parse_args()
    pg, vector_binary = args.pg_bin.resolve(), args.qdrant_bin.resolve()
    if Path.cwd().resolve() != ROOT or (ROOT / ".env").exists():
        parser.error("Run from the fresh repository root without a .env file.")
    os.umask(0o077)
    stage = "temporary fixture initialization"
    with tempfile.TemporaryDirectory(prefix="core-recovery-rehearsal-") as temp:
        root = Path(temp)
        raw = root / "source-raw"
        restored_raw = root / "restored-raw"
        base = {
            "PATH": "/usr/bin:/bin",
            "HOME": str(root),
            "LANG": "C.UTF-8",
            "APP_ENV": "testing",
            "DATABASE_POOL_SIZE": "0",
            "RAW_STORAGE_BACKEND": "local",
            "RAW_STORAGE_PATH": str(raw),
            "LITELLM_LOCAL_MODEL_COST_MAP": "True",
            "PYTHONPATH": os.pathsep.join(
                str(ROOT / part)
                for part in ("apps/api/src", "packages/shared/src", "packages/schemas/src")
            ),
        }
        cipher = Fernet(
            Fernet.generate_key()
        )  # ephemeral; not an operational key management system
        wall = time.monotonic()
        try:
            stage = "fresh source database and migration"
            with postgres(pg, root / "source-db", base) as (env, url):
                os.environ.clear()
                os.environ.update(base)
                os.environ.update(
                    {
                        "APP_ENV": "testing",
                        "DATABASE_POOL_SIZE": "0",
                        "DATABASE_URL": url,
                        "RAW_STORAGE_BACKEND": "local",
                        "RAW_STORAGE_PATH": str(raw),
                        "LITELLM_LOCAL_MODEL_COST_MAP": "True",
                    }
                )
                command(
                    [sys.executable, "-m", "alembic", "upgrade", "head"],
                    {**env, "DATABASE_URL": url},
                    root / "migrate.log",
                )
                command(
                    [sys.executable, "-m", "platform_api.seed"],
                    {**env, "DATABASE_URL": url},
                    root / "seed.log",
                )
                fixture = asyncio.run(seed(url, raw))
                db_dump = root / "source.dump"
                command([str(pg / "pg_dump"), "-Fc", "-f", str(db_dump)], env, root / "backup.log")
                db_hash = seal(cipher, db_dump.read_bytes(), root / "db.encrypted")
                db_dump.unlink()
                raw_hash = seal(
                    cipher, (raw / fixture["object_key"]).read_bytes(), root / "raw.encrypted"
                )
                # Commit a post-backup marker; never restore over the source.
                command(
                    [
                        str(pg / "psql"),
                        "-X",
                        "-v",
                        "ON_ERROR_STOP=1",
                        "-c",
                        "INSERT INTO workspaces "
                        "(id,name,slug,status,settings,created_at,updated_at) "
                        "VALUES ('00000000-0000-4000-8000-000000000003','After marker',"
                        "'core-recovery-after','active','{}',now(),now())",
                    ],
                    env,
                    root / "backup.log",
                )
                (raw / "after-marker.json").write_text("post backup only")
            stage = "fresh vector source and snapshot"
            with qdrant(vector_binary, root / "source-vector", base) as client:
                qcall(
                    client,
                    "PUT",
                    f"/collections/{COLLECTION}",
                    {"vectors": {"size": 3, "distance": "Dot"}},
                )
                qcall(
                    client,
                    "PUT",
                    f"/collections/{COLLECTION}/points?wait=true",
                    {
                        "points": [
                            {
                                "id": 1,
                                "vector": [1, 2, 3],
                                "payload": {
                                    "workspace": str(fixture["workspace"]),
                                    "text": "before",
                                },
                            },
                            {
                                "id": 2,
                                "vector": [3, 2, 1],
                                "payload": {
                                    "workspace": str(fixture["foreign"]),
                                    "text": "foreign",
                                },
                            },
                        ]
                    },
                )
                snapshot = qcall(client, "POST", f"/collections/{COLLECTION}/snapshots?wait=true")
                response = client.get(f"/collections/{COLLECTION}/snapshots/{snapshot['name']}")
                require(response.is_success, "Vector snapshot download failed")
                vector_hash = seal(cipher, response.content, root / "vector.encrypted")
                qcall(
                    client,
                    "PUT",
                    f"/collections/{COLLECTION}/points?wait=true",
                    {"points": [{"id": 3, "vector": [1, 1, 1], "payload": {"text": "after"}}]},
                )
            stage = "artifact integrity and separate restore"
            restore_start = time.monotonic()
            # Tamper rejection checks both the digest boundary and authenticated encryption.
            try:
                unseal(cipher, root / "db.encrypted", "0" * 64)
            except RuntimeError:
                pass
            else:
                raise RuntimeError("Invalid encrypted digest accepted")
            damaged = bytearray((root / "db.encrypted").read_bytes())
            damaged[len(damaged) // 2] ^= 1
            try:
                cipher.decrypt(bytes(damaged))
            except InvalidToken:
                pass
            else:
                raise RuntimeError("Tampered encrypted bytes accepted")
            dump = root / "restore.dump"
            dump.write_bytes(unseal(cipher, root / "db.encrypted", db_hash))
            restored_file = restored_raw / fixture["object_key"]
            restored_file.parent.mkdir(parents=True, mode=0o700)
            restored_file.write_bytes(unseal(cipher, root / "raw.encrypted", raw_hash))
            snapshot_file = root / "restore.snapshot"
            snapshot_file.write_bytes(unseal(cipher, root / "vector.encrypted", vector_hash))
            stage = "fresh replacement database restore and schema check"
            with postgres(pg, root / "target-db", base) as (env, url):
                command(
                    [
                        str(pg / "pg_restore"),
                        "--exit-on-error",
                        "--no-owner",
                        "--no-privileges",
                        "-d",
                        "core_fixture",
                        str(dump),
                    ],
                    env,
                    root / "restore.log",
                )
                command(
                    [sys.executable, "-m", "alembic", "check"],
                    {**env, "DATABASE_URL": url},
                    root / "restore.log",
                )
                asyncio.run(verify_database(url, restored_raw, fixture))
            stage = "fresh replacement Qdrant snapshot restore"
            with qdrant(vector_binary, root / "target-vector", base, snapshot_file) as client:
                count = qcall(
                    client, "POST", f"/collections/{COLLECTION}/points/count", {"exact": True}
                )
                require(count["count"] == 2, "Restored point count differs")
                point = qcall(
                    client,
                    "GET",
                    f"/collections/{COLLECTION}/points/1?with_payload=true&with_vector=true",
                )
                require(
                    point["vector"] == [1, 2, 3] and point["payload"]["text"] == "before",
                    "Restored vector or payload differs",
                )
                require(
                    client.get(f"/collections/{COLLECTION}/points/3").status_code == 404,
                    "Post-snapshot vector was restored",
                )
                scoped = qcall(
                    client,
                    "POST",
                    f"/collections/{COLLECTION}/points/scroll",
                    {
                        "filter": {
                            "must": [
                                {"key": "workspace", "match": {"value": str(fixture["workspace"])}}
                            ]
                        },
                        "with_payload": True,
                        "limit": 10,
                    },
                )
                require(
                    [item["id"] for item in scoped["points"]] == [1],
                    "Vector workspace filter differs",
                )
            print(
                json.dumps(
                    {
                        "result": "PASS",
                        "scope": "local synthetic PostgreSQL, raw files and Qdrant",
                        "restore_seconds": round(time.monotonic() - restore_start, 3),
                        "total_seconds": round(time.monotonic() - wall, 3),
                        "records": 2,
                        "points": 2,
                        "post_backup_markers_absent": True,
                        "authenticated_encryption_tamper_rejected": True,
                        "application_workspace_denial": True,
                        "not_verified": [
                            "Keycloak database/sign-in",
                            "Redis sessions",
                            "remote object store",
                            "queues/workers",
                            "operational retention/RPO/RTO",
                            "production rollback",
                        ],
                    }
                )
            )
        except Exception as exc:
            # Logs and temporary artifacts remain synthetic but are not delivered or retained.
            print(f"FAIL: {stage} ({type(exc).__name__})", file=sys.stderr)
            raise SystemExit(1) from None


if __name__ == "__main__":
    main()
