"""Bounded, local lexical reranking of authorized hybrid candidates."""

import math
import re
from collections import Counter
from collections.abc import Sequence

from llama_index.core.schema import TextNode

_TOKEN = re.compile(r"\w+", re.UNICODE)
_K1 = 1.2
_B = 0.75


def rerank_hybrid_candidates(
    query: str, candidates: Sequence[tuple[float, TextNode]]
) -> list[tuple[float, TextNode]]:
    """Blend fused rank with BM25 over only the already authorized candidates."""
    if not candidates:
        return []
    query_terms = set(_TOKEN.findall(query.casefold()))
    if not query_terms:
        return sorted(candidates, key=lambda item: (-item[0], item[1].node_id))

    document_terms = [Counter(_TOKEN.findall(node.text.casefold())) for _, node in candidates]
    document_count = len(candidates)
    average_length = sum(sum(terms.values()) for terms in document_terms) / document_count
    document_frequencies = Counter(
        term for terms in document_terms for term in query_terms if term in terms
    )
    lexical_scores: list[float] = []
    for terms in document_terms:
        length = sum(terms.values())
        length_factor = 1 - _B + _B * length / average_length if average_length else 1.0
        score = 0.0
        for term in query_terms:
            frequency = terms[term]
            if not frequency:
                continue
            inverse_document_frequency = math.log1p(
                (document_count - document_frequencies[term] + 0.5)
                / (document_frequencies[term] + 0.5)
            )
            score += (
                inverse_document_frequency
                * frequency
                * (_K1 + 1)
                / (frequency + _K1 * length_factor)
            )
        lexical_scores.append(score)

    max_fused = max(score for score, _ in candidates)
    max_lexical = max(lexical_scores)
    reranked = [
        (
            0.7 * fused / max_fused + 0.3 * lexical / max_lexical
            if max_lexical
            else fused / max_fused,
            node,
        )
        for (fused, node), lexical in zip(candidates, lexical_scores, strict=True)
    ]
    return sorted(reranked, key=lambda item: (-item[0], item[1].node_id))
