"""Populated Qdrant snapshot and restore acceptance."""

import os
from typing import cast
from uuid import uuid4

import pytest
from platform_api.vector.engine import QdrantIndex, point_id

_ACCEPTANCE_ENABLED = os.getenv("RUN_PHASE12_VECTOR_ACCEPTANCE") == "1"


@pytest.mark.asyncio
@pytest.mark.skipif(
    not _ACCEPTANCE_ENABLED,
    reason="Set RUN_PHASE12_VECTOR_ACCEPTANCE=1 to run against Qdrant.",
)
async def test_populated_collection_snapshot_restore_preserves_points() -> None:
    index = QdrantIndex()
    collection = f"phase12-snapshot-{uuid4().hex}"
    workspace_id = uuid4()
    document_id = uuid4()
    point_count = 1000
    await index.ensure_collection(collection, 3)
    try:
        expected_ids = {str(point_id(document_id, 1, ordinal)) for ordinal in range(point_count)}
        await index.upsert(
            collection,
            [
                {
                    "id": str(point_id(document_id, 1, ordinal)),
                    "vector": [1.0, ordinal / point_count, 0.25],
                    "payload": {
                        "workspace_id": str(workspace_id),
                        "document_id": str(document_id),
                        "version": 1,
                        "ordinal": ordinal,
                        "text": f"Synthetic snapshot point {ordinal}",
                    },
                }
                for ordinal in range(point_count)
            ],
        )
        snapshot = await index.create_snapshot(collection)
        snapshot_name = snapshot.get("name")
        checksum = snapshot.get("checksum")
        assert isinstance(snapshot_name, str) and snapshot_name
        assert isinstance(checksum, str) and checksum

        await index.restore_snapshot(collection, snapshot_name, checksum)

        assert await index.count_points(collection) == point_count
        response = await index.scroll_points(collection, None, limit=point_count)
        result_obj = response.get("result")
        assert isinstance(result_obj, dict)
        points_obj = cast(dict[str, object], result_obj).get("points")
        assert isinstance(points_obj, list)
        restored_points = cast(list[object], points_obj)
        restored_ids = {
            cast(dict[str, object], point)["id"]
            for point in restored_points
            if isinstance(point, dict)
        }
        assert restored_ids == expected_ids
    finally:
        await index.delete_collection(collection)
