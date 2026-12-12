"""Deterministic retrieval evaluation metrics."""

from collections.abc import Sequence


def retrieval_metrics(
    expected_document_ids: set[str],
    ranked_document_ids: Sequence[str],
    top_k: int,
) -> dict[str, float | int]:
    if not expected_document_ids:
        raise ValueError("expected_document_ids must not be empty")
    if top_k < 1:
        raise ValueError("top_k must be positive")

    unique_ranked = list(dict.fromkeys(ranked_document_ids))[:top_k]
    relevant_ranks = [
        rank
        for rank, document_id in enumerate(unique_ranked, start=1)
        if document_id in expected_document_ids
    ]
    hits = len(relevant_ranks)
    return {
        "precision_at_k": hits / top_k,
        "recall_at_k": hits / len(expected_document_ids),
        "reciprocal_rank": 1 / relevant_ranks[0] if relevant_ranks else 0.0,
        "relevant_count": hits,
        "expected_count": len(expected_document_ids),
        "retrieved_count": len(unique_ranked),
    }
