from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from platform_api.core.credential_crypto import (
    CredentialCryptoError,
    decrypt_credential_value,
    encrypt_credential_value,
)
from platform_shared.config import get_settings


@pytest.mark.asyncio
async def test_fernet_credentials_round_trip(monkeypatch: pytest.MonkeyPatch) -> None:
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setenv("CREDENTIAL_ENCRYPTION_KEY", key)
    monkeypatch.setenv("CREDENTIAL_ENCRYPTION_PROVIDER", "fernet")
    get_settings.cache_clear()
    workspace_id = uuid4()
    credential_id = uuid4()

    encrypted, key_version = await encrypt_credential_value(
        "db-password",
        workspace_id,
        credential_id,
    )
    cleartext = await decrypt_credential_value(
        encrypted,
        key_version,
        workspace_id,
        credential_id,
    )

    assert "db-password" not in encrypted
    assert key_version == "v1"
    assert cleartext == "db-password"
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_aws_kms_envelope_binds_secret_to_workspace_and_credential(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CREDENTIAL_ENCRYPTION_PROVIDER", "aws_kms")
    monkeypatch.setenv(
        "CREDENTIAL_KMS_KEY_ID",
        "arn:aws:kms:us-east-1:123456789012:key/test",
    )
    get_settings.cache_clear()

    class KmsClient:
        generate_context: dict[str, object] | None = None
        decrypt_context: dict[str, object] | None = None

        def generate_data_key(self, **kwargs: object) -> dict[str, object]:
            self.generate_context = kwargs
            return {"Plaintext": b"k" * 32, "CiphertextBlob": b"wrapped-data-key"}

        def decrypt(self, **kwargs: object) -> dict[str, object]:
            self.decrypt_context = kwargs
            if kwargs.get("EncryptionContext") != self.generate_context.get("EncryptionContext"):
                from botocore.exceptions import ClientError

                raise ClientError(
                    {"Error": {"Code": "AccessDeniedException", "Message": "context mismatch"}},
                    "Decrypt",
                )
            return {"Plaintext": b"k" * 32}

    client = KmsClient()
    monkeypatch.setattr(
        "platform_api.core.credential_crypto.boto3.client",
        lambda *_args, **_kwargs: client,
    )
    workspace_id = uuid4()
    credential_id = uuid4()

    encrypted, key_version = await encrypt_credential_value(
        "api-token",
        workspace_id,
        credential_id,
    )
    cleartext = await decrypt_credential_value(
        encrypted,
        key_version,
        workspace_id,
        credential_id,
    )

    assert key_version == "aws-kms-v1"
    assert cleartext == "api-token"
    assert client.generate_context is not None
    assert client.decrypt_context is not None
    assert client.generate_context["EncryptionContext"] == {
        "workspace_id": str(workspace_id),
        "credential_id": str(credential_id),
    }

    with pytest.raises(CredentialCryptoError, match="could not decrypt"):
        await decrypt_credential_value(
            encrypted,
            key_version,
            uuid4(),
            credential_id,
        )
    get_settings.cache_clear()
