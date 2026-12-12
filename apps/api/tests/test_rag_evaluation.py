import pytest
from platform_api.rag.evaluation import retrieval_metrics


def test_retrieval_metrics_use_unique_document_ranks_and_expected_recall() -> None:
    metrics = retrieval_metrics(
        {"expected-a", "expected-b"},
        ["other", "expected-a", "expected-a", "expected-b"],
        top_k=3,
    )

    assert metrics == {
        "precision_at_k": 2 / 3,
        "recall_at_k": 1.0,
        "reciprocal_rank": 0.5,
        "relevant_count": 2,
        "expected_count": 2,
        "retrieved_count": 3,
    }


def test_retrieval_metrics_reject_invalid_evaluation_inputs() -> None:
    with pytest.raises(ValueError, match="expected_document_ids"):
        retrieval_metrics(set(), ["document"], top_k=1)
    with pytest.raises(ValueError, match="top_k"):
        retrieval_metrics({"document"}, [], top_k=0)
