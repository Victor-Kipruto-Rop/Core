"""Embedding usage estimates and workspace quota configuration."""

import pytest
from platform_api.api.v1.endpoints.knowledge_bases import KnowledgeBaseCreate
from platform_api.models.core import Workspace
from platform_api.vector.usage import (
    DEFAULT_MONTHLY_BUDGET_MICROS,
    DEFAULT_MONTHLY_TOKEN_LIMIT,
    estimate_input_tokens,
    workspace_embedding_quota,
)
from pydantic import ValidationError


def test_embedding_token_estimate_is_bounded_and_nonzero() -> None:
    assert estimate_input_tokens([]) == 0
    assert estimate_input_tokens([""]) == 1
    assert estimate_input_tokens(["abc", "defghij"]) == 4


def test_workspace_quota_uses_conservative_defaults() -> None:
    workspace = Workspace(name="Example", slug="example", settings={})

    assert workspace_embedding_quota(workspace) == (
        DEFAULT_MONTHLY_TOKEN_LIMIT,
        DEFAULT_MONTHLY_BUDGET_MICROS,
    )


def test_workspace_quota_uses_valid_configured_limits() -> None:
    workspace = Workspace(
        name="Example",
        slug="example",
        settings={
            "embedding_quota": {
                "monthly_token_limit": 2_500_000,
                "monthly_budget_micros": 50_000_000,
            }
        },
    )

    assert workspace_embedding_quota(workspace) == (2_500_000, 50_000_000)


def test_workspace_quota_rejects_malformed_config_and_falls_back() -> None:
    workspace = Workspace(
        name="Example",
        slug="example",
        settings={"embedding_quota": {"monthly_token_limit": -1}},
    )

    assert workspace_embedding_quota(workspace) == (
        DEFAULT_MONTHLY_TOKEN_LIMIT,
        DEFAULT_MONTHLY_BUDGET_MICROS,
    )


def test_openai_knowledge_base_requires_explicit_external_authorization() -> None:
    payload = {
        "name": "Sensitive documents",
        "provider": "openai",
        "model": "text-embedding-3-small",
        "dimension": 1536,
    }

    with pytest.raises(ValidationError, match="external-data authorization"):
        KnowledgeBaseCreate(**payload)

    accepted = KnowledgeBaseCreate(
        **payload,
        external_embedding_authorized=True,
    )
    assert accepted.external_embedding_authorized is True
