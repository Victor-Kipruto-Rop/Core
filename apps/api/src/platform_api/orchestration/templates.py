from dataclasses import dataclass


@dataclass(frozen=True)
class PipelineTemplate:
    key: str
    name: str
    description: str
    node_types: tuple[str, ...]


PIPELINE_TEMPLATES: tuple[PipelineTemplate, ...] = (
    PipelineTemplate(
        key="source-health-check",
        name="Source connection and schema check",
        description="Test a configured source connection, then discover its schema.",
        node_types=("source.test_connection", "source.discover_schema"),
    ),
    PipelineTemplate(
        key="ingest-and-verify",
        name="Source ingestion and manifest verification",
        description="Extract source records into raw storage and verify their manifests.",
        node_types=("source.extract", "storage.verify_manifest"),
    ),
    PipelineTemplate(
        key="ingest-and-inspect",
        name="Source ingestion and object inspection",
        description="Extract source records, then inspect the persisted object metadata.",
        node_types=("source.extract", "storage.inspect_object"),
    ),
)


def pipeline_template_metadata(template: PipelineTemplate) -> dict[str, object]:
    return {
        "key": template.key,
        "name": template.name,
        "description": template.description,
        "node_types": list(template.node_types),
        "required_config": ["source_id"],
    }


def build_template_definition(template_key: str, source_id: str) -> dict[str, object]:
    template = next(
        (candidate for candidate in PIPELINE_TEMPLATES if candidate.key == template_key),
        None,
    )
    if template is None:
        raise KeyError(template_key)
    nodes: list[dict[str, object]] = []
    for index, node_type in enumerate(template.node_types):
        config: dict[str, object] = (
            {"source_id": source_id} if node_type.startswith("source.") else {}
        )
        nodes.append({"id": f"step-{index + 1}", "type": node_type, "config": config})
    edges: list[dict[str, object]] = [
        {"source": f"step-{index + 1}", "target": f"step-{index + 2}"}
        for index in range(len(nodes) - 1)
    ]
    return {"schema_version": 1, "nodes": nodes, "edges": edges}
