import asyncio
import base64
import json
import secrets
from typing import Any, Protocol, cast
from uuid import UUID

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from cryptography.exceptions import InvalidTag
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from platform_shared import get_settings


class CredentialCryptoError(Exception):
    pass


class KmsClient(Protocol):
    def generate_data_key(self, **kwargs: object) -> dict[str, object]: ...

    def decrypt(self, **kwargs: object) -> dict[str, object]: ...


class Boto3ClientFactory(Protocol):
    def __call__(self, service_name: str, *, region_name: str) -> object: ...


def _kms_client(region_name: str) -> KmsClient:
    boto3_module = cast(Any, boto3)
    factory = cast(Boto3ClientFactory, boto3_module.client)
    return cast(KmsClient, factory("kms", region_name=region_name))


def _generate_data_key(
    client: KmsClient,
    key_id: str,
    encryption_context: dict[str, str],
) -> dict[str, object]:
    return client.generate_data_key(
        KeyId=key_id,
        KeySpec="AES_256",
        EncryptionContext=encryption_context,
    )


def _decrypt_data_key(
    client: KmsClient,
    encrypted_key: bytes,
    key_id: str,
    encryption_context: dict[str, str],
) -> dict[str, object]:
    return client.decrypt(
        CiphertextBlob=encrypted_key,
        KeyId=key_id,
        EncryptionContext=encryption_context,
    )


def _encryption_context(workspace_id: UUID, credential_id: UUID) -> dict[str, str]:
    return {
        "workspace_id": str(workspace_id),
        "credential_id": str(credential_id),
    }


async def encrypt_credential_value(
    value: str,
    workspace_id: UUID,
    credential_id: UUID,
) -> tuple[str, str]:
    settings = get_settings()
    if settings.credential_encryption_provider == "fernet":
        key = settings.credential_encryption_key
        if key is None:
            raise CredentialCryptoError("Credential encryption is not configured.")
        try:
            encrypted = Fernet(key.get_secret_value().encode("utf-8")).encrypt(
                value.encode("utf-8")
            )
        except ValueError as exc:
            raise CredentialCryptoError("Credential encryption key is invalid.") from exc
        return encrypted.decode("ascii"), "v1"

    key_id = settings.credential_kms_key_id
    if not key_id:
        raise CredentialCryptoError("AWS KMS credential encryption is not configured.")
    encryption_context = _encryption_context(workspace_id, credential_id)
    try:
        client = _kms_client(settings.aws_region)
        response = await asyncio.to_thread(_generate_data_key, client, key_id, encryption_context)
    except (BotoCoreError, ClientError) as exc:
        raise CredentialCryptoError("AWS KMS could not generate a credential data key.") from exc
    plaintext_key = response.get("Plaintext")
    encrypted_key = response.get("CiphertextBlob")
    if not isinstance(plaintext_key, bytes) or not isinstance(encrypted_key, bytes):
        raise CredentialCryptoError("AWS KMS returned an invalid credential data key.")
    if len(plaintext_key) != 32:
        raise CredentialCryptoError("AWS KMS returned an invalid AES-256 data key.")

    nonce = secrets.token_bytes(12)
    associated_data = json.dumps(encryption_context, sort_keys=True, separators=(",", ":")).encode(
        "utf-8"
    )
    ciphertext = AESGCM(plaintext_key).encrypt(nonce, value.encode("utf-8"), associated_data)
    envelope = {
        "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
        "encrypted_data_key": base64.b64encode(encrypted_key).decode("ascii"),
        "nonce": base64.b64encode(nonce).decode("ascii"),
    }
    return json.dumps(envelope, sort_keys=True, separators=(",", ":")), "aws-kms-v1"


async def decrypt_credential_value(
    encrypted_value: str,
    key_version: str,
    workspace_id: UUID,
    credential_id: UUID,
) -> str:
    settings = get_settings()
    if key_version in {"v1", "fernet-v1"}:
        key = settings.credential_encryption_key
        if key is None:
            raise CredentialCryptoError("Credential decryption is not configured.")
        try:
            return (
                Fernet(key.get_secret_value().encode("utf-8"))
                .decrypt(encrypted_value.encode("ascii"))
                .decode("utf-8")
            )
        except (InvalidToken, ValueError, UnicodeError) as exc:
            raise CredentialCryptoError("The credential could not be decrypted.") from exc

    if key_version != "aws-kms-v1" or not settings.credential_kms_key_id:
        raise CredentialCryptoError("Credential encryption key version is unavailable.")
    try:
        envelope_value: object = json.loads(encrypted_value)
    except json.JSONDecodeError as exc:
        raise CredentialCryptoError("The credential envelope is invalid.") from exc
    if not isinstance(envelope_value, dict):
        raise CredentialCryptoError("The credential envelope is invalid.")
    envelope = cast(dict[str, object], envelope_value)
    ciphertext_value = envelope.get("ciphertext")
    encrypted_key_value = envelope.get("encrypted_data_key")
    nonce_value = envelope.get("nonce")
    if not all(
        isinstance(item, str) for item in (ciphertext_value, encrypted_key_value, nonce_value)
    ):
        raise CredentialCryptoError("The credential envelope is incomplete.")
    try:
        ciphertext = base64.b64decode(cast(str, ciphertext_value), validate=True)
        encrypted_key = base64.b64decode(cast(str, encrypted_key_value), validate=True)
        nonce = base64.b64decode(cast(str, nonce_value), validate=True)
    except ValueError as exc:
        raise CredentialCryptoError("The credential envelope is invalid.") from exc
    if len(nonce) != 12:
        raise CredentialCryptoError("The credential envelope is invalid.")

    encryption_context = _encryption_context(workspace_id, credential_id)
    try:
        client = _kms_client(settings.aws_region)
        response = await asyncio.to_thread(
            _decrypt_data_key,
            client,
            encrypted_key,
            settings.credential_kms_key_id,
            encryption_context,
        )
    except (BotoCoreError, ClientError) as exc:
        raise CredentialCryptoError("AWS KMS could not decrypt the credential data key.") from exc
    plaintext_key = response.get("Plaintext")
    if not isinstance(plaintext_key, bytes):
        raise CredentialCryptoError("AWS KMS returned an invalid credential data key.")
    if len(plaintext_key) != 32:
        raise CredentialCryptoError("AWS KMS returned an invalid AES-256 data key.")
    associated_data = json.dumps(encryption_context, sort_keys=True, separators=(",", ":")).encode(
        "utf-8"
    )
    try:
        return AESGCM(plaintext_key).decrypt(nonce, ciphertext, associated_data).decode("utf-8")
    except (InvalidTag, ValueError, UnicodeError) as exc:
        raise CredentialCryptoError("The credential could not be decrypted.") from exc
