from typing import cast
from uuid import UUID

import pytest
from platform_api.storage.keys import StorageLayer, bronze_batch_key, workspace_layer_prefix

WORKSPACE = UUID("11111111-1111-1111-1111-111111111111")
SOURCE = UUID("22222222-2222-2222-2222-222222222222")
RUN = UUID("33333333-3333-3333-3333-333333333333")
DIGEST = "a" * 64


def test_bronze_key_is_deterministic_and_workspace_scoped() -> None:
    assert bronze_batch_key(WORKSPACE, SOURCE, RUN, DIGEST) == (
        "workspaces/11111111-1111-1111-1111-111111111111/bronze/"
        "22222222-2222-2222-2222-222222222222/"
        "33333333-3333-3333-3333-333333333333/"
        f"{DIGEST}.json"
    )


def test_bronze_key_rejects_untrusted_digest_segments() -> None:
    with pytest.raises(ValueError, match="SHA-256"):
        bronze_batch_key(WORKSPACE, SOURCE, RUN, "../other-workspace")


def test_workspace_prefix_rejects_unsupported_layers() -> None:
    with pytest.raises(ValueError, match="Unsupported"):
        workspace_layer_prefix(WORKSPACE, cast(StorageLayer, "unknown"))
