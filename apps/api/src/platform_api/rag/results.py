"""Internal retrieval results. Keep raw evidence separate from source metadata."""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class SourceChunk:
    node_id: str
    text: str
    metadata: dict[str, object] = field(default_factory=dict[str, object])


@dataclass(frozen=True)
class RankedChunk:
    node: SourceChunk
    score: float
