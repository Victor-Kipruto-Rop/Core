from platform_api.orchestration.dag import TASK_TYPES, validate_definition
from platform_api.orchestration.templates import (
    PIPELINE_TEMPLATES,
    build_template_definition,
)


def test_pipeline_templates_compile_to_executable_registered_graphs() -> None:
    for template in PIPELINE_TEMPLATES:
        definition = build_template_definition(template.key, "source-id")
        assert validate_definition(definition) == [
            f"step-{index + 1}" for index in range(len(template.node_types))
        ]
        assert all(TASK_TYPES[node_type].available for node_type in template.node_types)
        assert {
            node["config"]["source_id"]
            for node in definition["nodes"]
            if node["type"].startswith("source.")
        } == {"source-id"}


def test_pipeline_template_rejects_unknown_key() -> None:
    try:
        build_template_definition("not-a-template", "source-id")
    except KeyError as error:
        assert error.args == ("not-a-template",)
    else:
        raise AssertionError("Unknown templates must not produce an executable definition.")
