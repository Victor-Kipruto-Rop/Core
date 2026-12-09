"""Workspace-scoped raw-manifest integrity verification."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from ..connectors.base import ConnectorError
from ..connectors.storage import get_raw_object_store
from ..models.ingestion import RawObjectManifest


async def verify_manifest_ids(
    session: AsyncSession,
    workspace_id: UUID,
    raw_manifest_ids: Sequence[str],
) -> dict[str, object]:
    """Verify only manifests owned by the workspace against their recorded backend."""
    if not raw_manifest_ids:
        raise RuntimeError("No manifest references were provided to verify.")
    verified: list[str] = []
    for raw_id in raw_manifest_ids:
        try:
            manifest_id = UUID(raw_id)
        except ValueError as exc:
            raise RuntimeError("A manifest reference is invalid.") from exc
        manifest = await session.get(RawObjectManifest, manifest_id)
        if manifest is None or manifest.workspace_id != workspace_id:
            raise RuntimeError("A manifest is not available in this workspace.")
        try:
            verified_object = await get_raw_object_store(manifest.storage_backend).verify(
                manifest.object_key, manifest.checksum_sha256
            )
        except ConnectorError as exc:
            raise RuntimeError("A raw storage object is unavailable.") from exc
        if not verified_object:
            raise RuntimeError("A raw storage checksum did not match its manifest.")
        verified.append(raw_id)
    return {"verified_manifest_ids": verified, "verified_count": len(verified)}
