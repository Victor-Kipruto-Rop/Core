"""PostgreSQL and Qdrant acceptance coverage for document-level authorization."""

import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from fastapi import Request
from httpx import ASGITransport, AsyncClient
from platform_api.api.v1.endpoints import knowledge_bases
from platform_api.core.auth import Principal, get_principal
from platform_api.database.engine import engine
from platform_api.database.session import get_db_session
from platform_api.main import create_app
from platform_api.models.auth import Permission, Role, RolePermission
from platform_api.models.core import User, Workspace, WorkspaceMembership
from platform_api.models.storage import StorageConnection, StorageObject
from platform_api.models.vector import (
    IndexedChunk,
    IndexedDocument,
    KnowledgeBase,
)
from platform_api.rag import retrieval
from platform_api.vector.engine import QdrantIndex, point_id
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"
_ISSUER = "https://phase12-vector-acceptance.example.test"
_PERMISSIONS = (
    "datasets.read",
    "datasets.update",
    "members.remove",
    "members.update",
    "workspace.read",
)


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against PostgreSQL and Qdrant.",
)
async def test_document_grants_gate_listing_chunks_and_live_vector_search(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with engine.connect() as connection:
        transaction = await connection.begin()
        application = create_app()
        workspace_ids = {"a": uuid.uuid4(), "b": uuid.uuid4()}
        user_names = ("owner", "grantee", "stranger", "foreign")
        user_ids = {name: uuid.uuid4() for name in user_names}
        membership_ids = {name: uuid.uuid4() for name in user_names}
        subjects = {name: f"phase12-{name}-{uuid.uuid4()}" for name in user_names}
        role_ids = {"owner": uuid.uuid4(), "reader-a": uuid.uuid4(), "reader-b": uuid.uuid4()}
        collection = f"phase12-rbac-{uuid.uuid4().hex}"
        qdrant = QdrantIndex()
        collection_created = False
        try:
            now = datetime.now(UTC)
            async with AsyncSession(
                bind=connection,
                expire_on_commit=False,
                join_transaction_mode="create_savepoint",
            ) as session:
                workspaces = [
                    Workspace(
                        id=workspace_ids[key],
                        name=f"Vector access {key.upper()}",
                        slug=f"phase12-vector-{key}-{workspace_ids[key].hex}",
                        status="active",
                        settings={},
                    )
                    for key in ("a", "b")
                ]
                users = [
                    User(
                        id=user_ids[name],
                        external_identity_id=subjects[name],
                        identity_issuer=_ISSUER,
                        email=f"{subjects[name]}@example.test",
                        display_name=name,
                        status="active",
                        email_verified=True,
                    )
                    for name in user_names
                ]
                roles = [
                    Role(
                        id=role_ids[name],
                        workspace_id=workspace_ids["b" if name == "reader-b" else "a"],
                        key=f"phase12-{name}-{role_ids[name].hex}",
                        name=f"Phase 12 {name}",
                        description="Temporary vector authorization acceptance role.",
                        is_system_role=False,
                    )
                    for name in role_ids
                ]
                memberships = [
                    WorkspaceMembership(
                        id=membership_ids[name],
                        workspace_id=workspace_ids["b" if name == "foreign" else "a"],
                        user_id=user_ids[name],
                        role="analyst",
                        role_id=role_ids[
                            "reader-b"
                            if name == "foreign"
                            else "owner"
                            if name == "owner"
                            else "reader-a"
                        ],
                        status="active",
                        joined_at=now,
                        authorization_version=1,
                    )
                    for name in user_names
                ]
                permissions_by_key = {
                    permission.key: permission
                    for permission in (
                        await session.scalars(
                            select(Permission).where(Permission.key.in_(_PERMISSIONS))
                        )
                    ).all()
                }
                for key in _PERMISSIONS:
                    if key not in permissions_by_key:
                        permission = Permission(
                            id=uuid.uuid4(),
                            key=key,
                            name=key,
                            description="Phase 12 vector acceptance permission.",
                            resource_type=key.split(".", maxsplit=1)[0],
                            action=key.rsplit(".", maxsplit=1)[-1],
                            created_at=now,
                        )
                        session.add(permission)
                        permissions_by_key[key] = permission
                await session.flush()
                role_permissions = [
                    RolePermission(
                        role_id=role_ids["owner"],
                        permission_id=permissions_by_key[key].id,
                        created_at=now,
                    )
                    for key in _PERMISSIONS
                ] + [
                    RolePermission(
                        role_id=role_ids[role_name],
                        permission_id=permissions_by_key[key].id,
                        created_at=now,
                    )
                    for role_name in ("reader-a", "reader-b")
                    for key in ("datasets.read", "workspace.read")
                ]
                connection_a = StorageConnection(
                    id=uuid.uuid4(),
                    workspace_id=workspace_ids["a"],
                    name=f"Phase 12 storage {uuid.uuid4().hex}",
                    provider="s3",
                    bucket="phase12-acceptance",
                    status="configured",
                    read_enabled=True,
                    write_enabled=True,
                )
                storage_objects = [
                    StorageObject(
                        id=uuid.uuid4(),
                        workspace_id=workspace_ids["a"],
                        connection_id=connection_a.id,
                        object_key=f"workspaces/{workspace_ids['a']}/acceptance/{index}.txt",
                        storage_layer="documents",
                        content_type="text/plain",
                        byte_size=32,
                        checksum_sha256=uuid.uuid4().hex * 2,
                        status="completed",
                        metadata_={},
                    )
                    for index in range(3)
                ]
                kb = KnowledgeBase(
                    id=uuid.uuid4(),
                    workspace_id=workspace_ids["a"],
                    name=f"Phase 12 RBAC {uuid.uuid4().hex}",
                    provider="ollama",
                    model="acceptance-vector",
                    dimension=3,
                    collection=collection,
                )
                documents = [
                    IndexedDocument(
                        id=uuid.uuid4(),
                        workspace_id=workspace_ids["a"],
                        knowledge_base_id=kb.id,
                        storage_object_id=storage_objects[0].id,
                        owner_user_id=user_ids["owner"],
                        content_hash="a" * 64,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=32,
                    ),
                    IndexedDocument(
                        id=uuid.uuid4(),
                        workspace_id=workspace_ids["a"],
                        knowledge_base_id=kb.id,
                        storage_object_id=storage_objects[1].id,
                        owner_user_id=user_ids["stranger"],
                        content_hash="b" * 64,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=32,
                    ),
                    IndexedDocument(
                        id=uuid.uuid4(),
                        workspace_id=workspace_ids["a"],
                        knowledge_base_id=kb.id,
                        storage_object_id=storage_objects[2].id,
                        owner_user_id=None,
                        content_hash="c" * 64,
                        version=1,
                        status="completed",
                        chunk_count=1,
                        byte_size=32,
                    ),
                ]
                chunks = [
                    IndexedChunk(
                        id=point_id(document.id, 1, 0),
                        workspace_id=workspace_ids["a"],
                        document_id=document.id,
                        version=1,
                        ordinal=0,
                        content_hash=hash_value,
                        text=text,
                        source_start=0,
                        source_end=len(text),
                    )
                    for document, hash_value, text in zip(
                        documents,
                        ("a" * 64, "b" * 64, "c" * 64),
                        ("owner-only content", "stranger-only content", "legacy content"),
                        strict=True,
                    )
                ]
                session.add_all([*workspaces, *users])
                await session.flush()
                session.add_all(roles)
                await session.flush()
                session.add_all(role_permissions)
                session.add_all([*memberships, connection_a, kb])
                await session.flush()
                session.add_all(storage_objects)
                await session.flush()
                session.add_all(documents)
                await session.flush()
                session.add_all(chunks)
                await session.commit()

            principals = {
                name: Principal(
                    str(user_ids[name]),
                    "user",
                    subjects[name],
                    _ISSUER,
                    f"{subjects[name]}@example.test",
                    name,
                )
                for name in user_names
            }

            async def principal_override(request: Request) -> Principal:
                subject = request.headers.get("X-Test-Subject")
                for name, principal in principals.items():
                    if subjects[name] == subject:
                        return principal
                raise AssertionError("A known Phase 12 acceptance subject is required.")

            async def session_override() -> AsyncIterator[AsyncSession]:
                async with AsyncSession(
                    bind=connection,
                    expire_on_commit=False,
                    join_transaction_mode="create_savepoint",
                ) as session:
                    yield session

            async def fixed_embedding(
                session: AsyncSession,
                knowledge_base: KnowledgeBase,
                texts: list[str],
                *,
                job_id: uuid.UUID | None = None,
            ) -> list[list[float]]:
                assert knowledge_base.id is not None
                return [[1.0, 0.0, 0.0] for _ in texts]

            monkeypatch.setattr(knowledge_bases, "embed_with_quota", fixed_embedding)
            monkeypatch.setattr(retrieval, "embed_with_quota", fixed_embedding)
            application.dependency_overrides[get_principal] = principal_override
            application.dependency_overrides[get_db_session] = session_override
            await qdrant.ensure_collection(collection, 3)
            collection_created = True
            await qdrant.upsert(
                collection,
                [
                    {
                        "id": str(point_id(document.id, 1, 0)),
                        "vector": [1.0, 0.0, 0.0],
                        "payload": {
                            "workspace_id": str(workspace_ids["a"]),
                            "knowledge_base_id": str(kb.id),
                            "document_id": str(document.id),
                            "storage_object_id": str(document.storage_object_id),
                            "version": 1,
                            "ordinal": 0,
                            "text": text,
                            "owner_user_id": (
                                str(document.owner_user_id) if document.owner_user_id else None
                            ),
                            "granted_user_ids": [],
                        },
                    }
                    for document, text in zip(
                        documents,
                        ("owner-only content", "stranger-only content", "legacy content"),
                        strict=True,
                    )
                ],
            )

            async with AsyncClient(
                transport=ASGITransport(app=application),
                base_url="http://phase12-vector-acceptance",
            ) as client:
                workspace_a = f"/api/v1/workspaces/{workspace_ids['a']}"
                workspace_b = f"/api/v1/workspaces/{workspace_ids['b']}"
                base_a = f"{workspace_a}/knowledge-bases/{kb.id}"
                headers = {name: {"X-Test-Subject": subjects[name]} for name in user_names}

                hidden_before_grant = await client.get(
                    f"{base_a}/documents",
                    headers=headers["grantee"],
                )
                assert hidden_before_grant.status_code == 200
                assert hidden_before_grant.json()["items"] == []
                hidden_stats = await client.get(
                    f"{base_a}/index-stats",
                    headers=headers["grantee"],
                )
                assert hidden_stats.status_code == 200
                assert hidden_stats.json()["point_count"] == 0

                denied_chunks = await client.get(
                    f"{base_a}/documents/{documents[0].id}/chunks",
                    headers=headers["grantee"],
                )
                assert denied_chunks.status_code == 404

                grant_response = await client.put(
                    f"{base_a}/documents/{documents[0].id}/grants",
                    headers=headers["owner"],
                    json={"user_ids": [str(user_ids["grantee"])]},
                )
                assert grant_response.status_code == 200
                assert grant_response.json()["user_ids"] == [str(user_ids["grantee"])]

                visible_after_grant = await client.get(
                    f"{base_a}/documents",
                    headers=headers["grantee"],
                )
                visible_items = visible_after_grant.json()["items"]
                assert [item["id"] for item in visible_items] == [str(documents[0].id)]
                granted_stats = await client.get(
                    f"{base_a}/index-stats",
                    headers=headers["grantee"],
                )
                assert granted_stats.status_code == 200
                assert granted_stats.json()["point_count"] == 1

                chunks_response = await client.get(
                    f"{base_a}/documents/{documents[0].id}/chunks",
                    headers=headers["grantee"],
                )
                assert chunks_response.status_code == 200
                assert chunks_response.json()["items"][0]["text"] == "owner-only content"

                grantee_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert grantee_search.status_code == 200
                assert {
                    item["payload"]["document_id"] for item in grantee_search.json()["items"]
                } == {str(documents[0].id)}

                grantee_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["grantee"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert grantee_hybrid.status_code == 200
                assert {
                    item["source"]["document_id"] for item in grantee_hybrid.json()["items"]
                } == {str(documents[0].id)}

                stranger_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["stranger"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert stranger_search.status_code == 200
                assert {
                    item["payload"]["document_id"] for item in stranger_search.json()["items"]
                } == {str(documents[1].id)}
                stranger_stats = await client.get(
                    f"{base_a}/index-stats",
                    headers=headers["stranger"],
                )
                assert stranger_stats.status_code == 200
                assert stranger_stats.json()["point_count"] == 1

                legacy_grant = await client.put(
                    f"{base_a}/documents/{documents[2].id}/grants",
                    headers=headers["owner"],
                    json={"user_ids": [str(user_ids["grantee"])]},
                )
                assert legacy_grant.status_code == 200
                legacy_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert legacy_search.status_code == 200
                assert {
                    item["payload"]["document_id"] for item in legacy_search.json()["items"]
                } == {str(documents[0].id), str(documents[2].id)}
                legacy_stats = await client.get(
                    f"{base_a}/index-stats",
                    headers=headers["grantee"],
                )
                assert legacy_stats.status_code == 200
                assert legacy_stats.json()["point_count"] == 2
                legacy_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["grantee"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert legacy_hybrid.status_code == 200
                assert {
                    item["source"]["document_id"] for item in legacy_hybrid.json()["items"]
                } == {str(documents[0].id), str(documents[2].id)}

                revoke_response = await client.put(
                    f"{base_a}/documents/{documents[0].id}/grants",
                    headers=headers["owner"],
                    json={"user_ids": []},
                )
                assert revoke_response.status_code == 200
                after_revoke = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert after_revoke.status_code == 200
                assert {
                    item["payload"]["document_id"] for item in after_revoke.json()["items"]
                } == {str(documents[2].id)}
                revoked_stats = await client.get(
                    f"{base_a}/index-stats",
                    headers=headers["grantee"],
                )
                assert revoked_stats.status_code == 200
                assert revoked_stats.json()["point_count"] == 1
                after_revoke_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["grantee"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert after_revoke_hybrid.status_code == 200
                assert {
                    item["source"]["document_id"] for item in after_revoke_hybrid.json()["items"]
                } == {str(documents[2].id)}

                cross_workspace = await client.post(
                    f"{workspace_b}/knowledge-bases/{kb.id}/search",
                    headers=headers["foreign"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert cross_workspace.status_code == 404
                wrong_workspace_membership = await client.post(
                    f"{base_a}/search",
                    headers=headers["foreign"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert wrong_workspace_membership.status_code == 403
                cross_workspace_hybrid = await client.post(
                    f"{workspace_b}/rag/retrieve",
                    headers=headers["foreign"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert cross_workspace_hybrid.status_code == 404
                wrong_workspace_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["foreign"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert wrong_workspace_hybrid.status_code == 403

                suspend_grantee = await client.patch(
                    f"{workspace_a}/members/{membership_ids['grantee']}",
                    headers=headers["owner"],
                    json={"status": "suspended"},
                )
                assert suspend_grantee.status_code == 200
                assert suspend_grantee.json()["data"]["status"] == "suspended"
                suspended_documents = await client.get(
                    f"{base_a}/documents",
                    headers=headers["grantee"],
                )
                assert suspended_documents.status_code == 403
                suspended_chunks = await client.get(
                    f"{base_a}/documents/{documents[2].id}/chunks",
                    headers=headers["grantee"],
                )
                assert suspended_chunks.status_code == 403
                suspended_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert suspended_search.status_code == 403
                suspended_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["grantee"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert suspended_hybrid.status_code == 403

                reactivate_grantee = await client.patch(
                    f"{workspace_a}/members/{membership_ids['grantee']}",
                    headers=headers["owner"],
                    json={"status": "active"},
                )
                assert reactivate_grantee.status_code == 200
                restored_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert restored_search.status_code == 200
                assert {
                    item["payload"]["document_id"] for item in restored_search.json()["items"]
                } == {str(documents[2].id)}

                remove_grantee = await client.delete(
                    f"{workspace_a}/members/{membership_ids['grantee']}",
                    headers=headers["owner"],
                )
                assert remove_grantee.status_code == 204
                removed_search = await client.post(
                    f"{base_a}/search",
                    headers=headers["grantee"],
                    json={"query": "matching query", "top_k": 10},
                )
                assert removed_search.status_code == 403
                removed_documents = await client.get(
                    f"{base_a}/documents",
                    headers=headers["grantee"],
                )
                assert removed_documents.status_code == 403
                removed_chunks = await client.get(
                    f"{base_a}/documents/{documents[2].id}/chunks",
                    headers=headers["grantee"],
                )
                assert removed_chunks.status_code == 403
                removed_hybrid = await client.post(
                    f"{workspace_a}/rag/retrieve",
                    headers=headers["grantee"],
                    json={
                        "query": "content",
                        "knowledge_base_ids": [str(kb.id)],
                        "strategy": "hybrid",
                    },
                )
                assert removed_hybrid.status_code == 403
        finally:
            application.dependency_overrides.clear()
            try:
                if collection_created:
                    await qdrant.delete_collection(collection)
            finally:
                await transaction.rollback()
