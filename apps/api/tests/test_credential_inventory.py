from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Response
from platform_api.api.v1.endpoints.security import CredentialCreate, create_credential
from platform_api.core.credential_crypto import CredentialCryptoError
from platform_api.models.audit import AuditLog
from platform_api.models.auth import CredentialVersion
from platform_api.models.connector import Credential


def context() -> SimpleNamespace:
    return SimpleNamespace(
        workspace=SimpleNamespace(id=uuid4()),
        membership=SimpleNamespace(user_id=uuid4()),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="credential-fixture",
    )


def session() -> SimpleNamespace:
    fake = SimpleNamespace(
        add=Mock(), commit=AsyncMock(), rollback=AsyncMock(), refresh=AsyncMock()
    )

    async def flush() -> None:
        fake.add.call_args.args[0].id = uuid4()

    fake.flush = AsyncMock(side_effect=flush)
    return fake


async def test_create_credential_returns_only_metadata_and_records_safe_audit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    scope, db, response = context(), session(), Response()
    encrypt = AsyncMock(return_value=("fixture-ciphertext", "v1"))
    monkeypatch.setattr("platform_api.api.v1.endpoints.security.encrypt_credential_value", encrypt)
    result = await create_credential(
        CredentialCreate(
            name="Local fixture", credential_type="api_key", plaintext_value="synthetic-only"
        ),
        scope,
        db,
        response=response,
    )
    cred, version, audit = [call.args[0] for call in db.add.call_args_list]
    assert isinstance(cred, Credential)
    assert isinstance(version, CredentialVersion)
    assert isinstance(audit, AuditLog)
    encrypt.assert_awaited_once_with("synthetic-only", scope.workspace.id, cred.id)
    assert version.workspace_id == scope.workspace.id and version.credential_id == cred.id
    assert version.encrypted_payload == "fixture-ciphertext"
    assert result["data"] == {
        "id": str(cred.id),
        "name": "Local fixture",
        "credential_type": "api_key",
        "status": "active",
    }
    assert audit.metadata_ == {}
    assert audit.action == "credential.created"
    assert response.headers["Cache-Control"] == "no-store"
    db.commit.assert_awaited_once()


async def test_create_credential_rolls_back_on_encryption_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db = session()
    monkeypatch.setattr(
        "platform_api.api.v1.endpoints.security.encrypt_credential_value",
        AsyncMock(side_effect=CredentialCryptoError("Encryption unavailable.")),
    )
    with pytest.raises(HTTPException) as err:
        await create_credential(
            CredentialCreate(
                name="Failed fixture", credential_type="api_key", plaintext_value="synthetic-only"
            ),
            context(),
            db,
            response=Response(),
        )
    assert err.value.status_code == 503
    db.rollback.assert_awaited_once()
    db.commit.assert_not_awaited()
    assert db.add.call_count == 1
