import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from fastapi import Request
from httpx import ASGITransport, AsyncClient
from platform_api.core.auth import Principal, get_principal
from platform_api.database.engine import engine
from platform_api.database.session import get_db_session
from platform_api.main import create_app
from platform_api.models.audit import AuditLog
from platform_api.models.auth import Permission, Role, RolePermission
from platform_api.models.core import User, Workspace, WorkspaceMembership
from platform_api.models.dataset import Dataset
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

_ACCEPTANCE_ENABLED = os.getenv("RUN_CATALOG_RBAC_ACCEPTANCE") == "1"
_ISSUER = "https://catalog-acceptance.example.test"
_PERMISSIONS = ("datasets.read", "datasets.update")


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_CATALOG_RBAC_ACCEPTANCE=1 to run against PostgreSQL.",
)
async def test_catalog_role_permissions_and_workspace_isolation() -> None:
    async with engine.connect() as connection:
        transaction = await connection.begin()
        application = create_app()
        try:
            now = datetime.now(UTC)
            workspace_a_id = uuid.uuid4()
            workspace_b_id = uuid.uuid4()
            dataset_a_id = uuid.uuid4()
            subjects = {
                name: f"catalog-{name}-{uuid.uuid4()}"
                for name in ("reader-a", "editor-a", "reader-b", "editor-b")
            }
            user_ids = {name: uuid.uuid4() for name in subjects}
            role_ids = {
                name: uuid.uuid4() for name in ("reader-a", "editor-a", "reader-b", "editor-b")
            }

            await connection.execute(
                Workspace.__table__.insert(),
                [
                    {
                        "id": workspace_a_id,
                        "name": "Catalog acceptance A",
                        "slug": f"catalog-a-{workspace_a_id.hex}",
                        "status": "active",
                        "settings": {},
                        "created_at": now,
                        "updated_at": now,
                    },
                    {
                        "id": workspace_b_id,
                        "name": "Catalog acceptance B",
                        "slug": f"catalog-b-{workspace_b_id.hex}",
                        "status": "active",
                        "settings": {},
                        "created_at": now,
                        "updated_at": now,
                    },
                ],
            )
            await connection.execute(
                User.__table__.insert(),
                [
                    {
                        "id": user_ids[name],
                        "external_identity_id": subjects[name],
                        "identity_issuer": _ISSUER,
                        "email": f"{subjects[name]}@example.test",
                        "display_name": name,
                        "status": "active",
                        "email_verified": True,
                        "profile_metadata": {},
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in subjects
                ],
            )
            role_workspace = {
                "reader-a": workspace_a_id,
                "editor-a": workspace_a_id,
                "reader-b": workspace_b_id,
                "editor-b": workspace_b_id,
            }
            await connection.execute(
                Role.__table__.insert(),
                [
                    {
                        "id": role_ids[name],
                        "workspace_id": role_workspace[name],
                        "key": f"catalog-{name}",
                        "name": f"Catalog {name}",
                        "description": "Temporary catalog acceptance role.",
                        "is_system_role": False,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in role_ids
                ],
            )
            await connection.execute(
                WorkspaceMembership.__table__.insert(),
                [
                    {
                        "id": uuid.uuid4(),
                        "workspace_id": role_workspace[name],
                        "user_id": user_ids[name],
                        "role": "analyst" if name.startswith("reader") else "editor",
                        "role_id": role_ids[name],
                        "status": "active",
                        "joined_at": now,
                        "authorization_version": 1,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for name in role_ids
                ],
            )

            permission_ids = dict(
                (
                    await connection.execute(
                        select(Permission.id, Permission.key).where(
                            Permission.key.in_(_PERMISSIONS)
                        )
                    )
                ).all()
            )
            missing_permissions = set(_PERMISSIONS) - set(permission_ids.values())
            for key in missing_permissions:
                permission_id = uuid.uuid4()
                await connection.execute(
                    Permission.__table__.insert().values(
                        id=permission_id,
                        key=key,
                        name=key,
                        description="Temporary catalog acceptance permission.",
                        resource_type="datasets",
                        action=key.rsplit(".", maxsplit=1)[-1],
                        created_at=now,
                    )
                )
                permission_ids[permission_id] = key
            id_by_key = {key: permission_id for permission_id, key in permission_ids.items()}
            role_permissions = []
            for name, role_id in role_ids.items():
                keys = _PERMISSIONS if name.startswith("editor") else ("datasets.read",)
                role_permissions.extend(
                    {
                        "role_id": role_id,
                        "permission_id": id_by_key[key],
                        "created_at": now,
                    }
                    for key in keys
                )
            await connection.execute(RolePermission.__table__.insert(), role_permissions)
            await connection.execute(
                Dataset.__table__.insert().values(
                    id=dataset_a_id,
                    workspace_id=workspace_a_id,
                    name="Workspace A customer data",
                    description="Temporary tenant isolation fixture.",
                    business_domain="acceptance",
                    catalog_tags=["acceptance"],
                    dataset_type="tabular",
                    storage_layer="silver",
                    schema_definition={
                        "type": "object",
                        "properties": {"customer_email": {"type": "string"}},
                    },
                    classification="internal",
                    status="ready",
                    created_at=now,
                    updated_at=now,
                )
            )

            principals = {
                name: Principal(
                    str(user_ids[name]),
                    "user",
                    subjects[name],
                    _ISSUER,
                    f"{subjects[name]}@example.test",
                    name,
                )
                for name in subjects
            }

            async def principal_override(request: Request) -> Principal:
                subject = request.headers.get("X-Test-Subject")
                for name, principal in principals.items():
                    if subjects[name] == subject:
                        return principal
                raise AssertionError("A known acceptance-test subject is required.")

            async def session_override() -> AsyncIterator[AsyncSession]:
                async with AsyncSession(
                    bind=connection,
                    expire_on_commit=False,
                    join_transaction_mode="create_savepoint",
                ) as session:
                    yield session

            application.dependency_overrides[get_principal] = principal_override
            application.dependency_overrides[get_db_session] = session_override
            async with AsyncClient(
                transport=ASGITransport(app=application),
                base_url="http://catalog-acceptance",
            ) as client:
                headers = {name: {"X-Test-Subject": subjects[name]} for name in subjects}
                workspace_a = f"/api/v1/workspaces/{workspace_a_id}"
                workspace_b = f"/api/v1/workspaces/{workspace_b_id}"
                dataset_a = f"/datasets/{dataset_a_id}"
                term_payload = {
                    "term": "Customer email",
                    "definition": "A contact address.",
                    "dataset_id": str(dataset_a_id),
                    "field_name": "customer_email",
                }

                created = await client.post(
                    f"{workspace_a}/glossary-terms",
                    headers=headers["editor-a"],
                    json=term_payload,
                )
                assert created.status_code == 201
                term_id = created.json()["data"]["id"]

                denied_metadata_update = await client.patch(
                    f"{workspace_a}{dataset_a}/catalog",
                    headers=headers["reader-a"],
                    json={"description": "Reader cannot update metadata."},
                )
                assert denied_metadata_update.status_code == 403
                metadata_update = await client.patch(
                    f"{workspace_a}{dataset_a}/catalog",
                    headers=headers["editor-a"],
                    json={
                        "description": "Reviewed customer dataset.",
                        "business_domain": "Customer analytics",
                        "catalog_tags": ["acceptance", "customer"],
                    },
                )
                assert metadata_update.status_code == 200
                assert metadata_update.json()["data"]["catalog_tags"] == [
                    "acceptance",
                    "customer",
                ]

                reader_terms = await client.get(
                    f"{workspace_a}/glossary-terms",
                    headers=headers["reader-a"],
                )
                assert reader_terms.status_code == 200
                assert [item["id"] for item in reader_terms.json()["data"]] == [term_id]

                denied_term = await client.post(
                    f"{workspace_a}/glossary-terms",
                    headers=headers["reader-a"],
                    json={"term": "Denied", "definition": "Read-only role."},
                )
                assert denied_term.status_code == 403
                denied_classification = await client.put(
                    f"{workspace_a}{dataset_a}/classifications",
                    headers=headers["reader-a"],
                    json={
                        "field_name": "customer_email",
                        "classification": "confidential",
                    },
                )
                assert denied_classification.status_code == 403

                reviewed = await client.put(
                    f"{workspace_a}{dataset_a}/classifications",
                    headers=headers["editor-a"],
                    json={
                        "field_name": "customer_email",
                        "classification": "confidential",
                    },
                )
                assert reviewed.status_code == 200
                assert reviewed.json()["data"]["reviewed"] is True

                updated = await client.patch(
                    f"{workspace_a}/glossary-terms/{term_id}",
                    headers=headers["editor-a"],
                    json={"definition": "Updated contact address."},
                )
                assert updated.status_code == 200
                assert updated.json()["data"]["definition"] == "Updated contact address."

                foreign_dataset = await client.get(
                    f"{workspace_b}{dataset_a}",
                    headers=headers["reader-b"],
                )
                assert foreign_dataset.status_code == 404
                foreign_metadata_update = await client.patch(
                    f"{workspace_b}{dataset_a}/catalog",
                    headers=headers["editor-b"],
                    json={"description": "Cross-workspace update."},
                )
                assert foreign_metadata_update.status_code == 404
                foreign_link = await client.post(
                    f"{workspace_b}/glossary-terms",
                    headers=headers["editor-b"],
                    json=term_payload,
                )
                assert foreign_link.status_code == 404
                foreign_workspace = await client.get(
                    f"{workspace_b}/glossary-terms",
                    headers=headers["reader-a"],
                )
                assert foreign_workspace.status_code == 403

                workspace_b_terms = await client.get(
                    f"{workspace_b}/glossary-terms",
                    headers=headers["reader-b"],
                )
                assert workspace_b_terms.status_code == 200
                assert workspace_b_terms.json()["data"] == []

                deleted = await client.delete(
                    f"{workspace_a}/glossary-terms/{term_id}",
                    headers=headers["editor-a"],
                )
                assert deleted.status_code == 204
                audit_rows = await connection.execute(
                    select(
                        AuditLog.action,
                        AuditLog.metadata_.label("audit_metadata"),
                    ).where(
                        AuditLog.workspace_id == workspace_a_id,
                        AuditLog.resource_id == dataset_a_id,
                    )
                )
                metadata_audit = next(
                    row for row in audit_rows if row.action == "dataset.catalog_metadata_updated"
                )
                assert metadata_audit.audit_metadata == {
                    "fields": ["business_domain", "catalog_tags", "description"]
                }
        finally:
            application.dependency_overrides.clear()
            await transaction.rollback()
