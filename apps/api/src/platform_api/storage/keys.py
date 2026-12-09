"""Server-built keys for new workspace storage objects.

Legacy Phase 05 keys remain valid through their persisted manifest records.
"""

import re
from typing import Literal
from uuid import UUID

StorageLayer = Literal[
    "bronze",
    "silver",
    "gold",
    "quarantine",
    "documents",
    "exports",
    "manifests",
    "artifacts",
    "temporary",
]

_LAYERS = frozenset(
    {
        "bronze",
        "silver",
        "gold",
        "quarantine",
        "documents",
        "exports",
        "manifests",
        "artifacts",
        "temporary",
    }
)
_SHA256 = re.compile(r"[0-9a-f]{64}\Z")


def workspace_layer_prefix(workspace_id: UUID, layer: StorageLayer) -> str:
    """Return an opaque workspace prefix for a supported storage layer."""
    if layer not in _LAYERS:
        raise ValueError("Unsupported storage layer")
    return f"workspaces/{workspace_id}/{layer}/"


def bronze_batch_key(
    workspace_id: UUID,
    source_id: UUID,
    run_id: UUID,
    content_sha256: str,
) -> str:
    """Keep source, run, and immutable content identity in each Bronze batch key."""
    if _SHA256.fullmatch(content_sha256) is None:
        raise ValueError("Bronze object content digest must be lowercase SHA-256")
    return (
        f"{workspace_layer_prefix(workspace_id, 'bronze')}"
        f"{source_id}/{run_id}/{content_sha256}.json"
    )


def managed_object_key(
    workspace_id: UUID,
    layer: StorageLayer,
    owner_id: UUID,
    filename: str,
    checksum_sha256: str | None = None,
) -> str:
    """Build a server-owned key for uploads, exports and publication artifacts."""
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "-", filename).strip(".")
    if not safe_name or len(safe_name) > 255:
        raise ValueError("Storage object filename is invalid")
    suffix = f"-{checksum_sha256}" if checksum_sha256 else ""
    return f"{workspace_layer_prefix(workspace_id, layer)}{owner_id}/{safe_name}{suffix}"
