from pathlib import Path

import pytest
from platform_api.connectors.storage import LocalRawObjectStore


@pytest.mark.asyncio
async def test_local_raw_store_verifies_existing_and_legacy_keys(tmp_path: Path) -> None:
    store = LocalRawObjectStore(tmp_path)
    stored = await store.put("legacy/source/batch.json", b"records")

    assert await store.verify(stored.object_key, stored.checksum_sha256)
    assert not await store.verify(stored.object_key, "0" * 64)
    assert not await store.verify("../outside.json", stored.checksum_sha256)
