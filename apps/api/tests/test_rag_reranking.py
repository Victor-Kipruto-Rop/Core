"""Local hybrid reranking keeps source text within the authorized candidate set."""

from llama_index.core.schema import TextNode
from platform_api.rag.reranking import rerank_hybrid_candidates


def test_hybrid_reranking_promotes_a_better_lexical_match() -> None:
    unrelated = TextNode(id_="a", text="The blue train leaves the station.")
    relevant = TextNode(id_="b", text="The violet waiver date is 2042-04-05.")

    ranked = rerank_hybrid_candidates(
        "violet waiver date",
        [(0.02, unrelated), (0.019, relevant)],
    )

    assert [node.node_id for _, node in ranked] == ["b", "a"]
    assert all(0 <= score <= 1 for score, _ in ranked)


def test_hybrid_reranking_preserves_fused_order_without_lexical_matches() -> None:
    first = TextNode(id_="a", text="The blue train leaves.")
    second = TextNode(id_="b", text="The red ferry arrives.")

    ranked = rerank_hybrid_candidates("violet waiver", [(0.02, first), (0.01, second)])

    assert [node.node_id for _, node in ranked] == ["a", "b"]
    assert [score for score, _ in ranked] == [1.0, 0.5]
