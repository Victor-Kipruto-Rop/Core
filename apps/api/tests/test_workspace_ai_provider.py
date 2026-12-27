from collections.abc import AsyncIterator
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from litellm.types.utils import Choices, Message, ModelResponse
from platform_api.api.v1.endpoints import workspaces
from platform_api.main import create_app
from platform_api.models.auth import CredentialVersion
from platform_api.rag import connection, providers
from platform_api.rag.connection import (
    ProviderConnectionError,
    ProviderSelectionInput,
    WorkspaceModel,
)
from platform_api.rag.providers import (
    ChatCompletion,
    ChatMessage,
    ChatStreamEvent,
    LLMProviderError,
)
from platform_shared import Settings
from pydantic import ValidationError


def make_context(role: str = "owner") -> SimpleNamespace:
    workspace = SimpleNamespace(
        id=uuid4(),
        name="Research",
        slug="research",
        status="active",
        deleted_at=None,
        workspace_type="individual",
        organization_profile=None,
        settings={
            "onboarding": {"infrastructure_provider": "minio"},
            "workspace_setup": {
                "ai_workspace_only": True,
                "preferences_completed": True,
                "team_status": "skipped",
                "source_status": "skipped",
            },
        },
    )
    return SimpleNamespace(
        workspace=workspace,
        role=SimpleNamespace(key=role),
        membership=SimpleNamespace(
            user_id=uuid4(),
            status="active",
            suspended_at=None,
            onboarding_completed_at=None,
        ),
        principal=SimpleNamespace(principal_type="user"),
        correlation_id="stage-proof",
    )


def selection() -> ProviderSelectionInput:
    return ProviderSelectionInput(
        provider="anthropic",
        api_key="mock-provider-key",
        model="claude-test",
        authorize_test_inference=True,
    )


async def test_discovery_uses_fixed_gemini_endpoint_and_filters_capabilities(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    original = httpx.AsyncClient

    def transport(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "generativelanguage.googleapis.com"
        assert request.url.path == "/v1beta/models"
        assert request.headers["x-goog-api-key"] == "mock-provider-key"
        assert "mock-provider-key" not in str(request.url)
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "models/gemini-test",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-embedding-test",
                        "supportedGenerationMethods": ["embedContent"],
                    },
                    {"name": "models/no-generate", "supportedGenerationMethods": []},
                ]
            },
        )

    monkeypatch.setattr(
        connection.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(transport), **kwargs),
    )
    assert await connection.discover_models("gemini", "mock-provider-key") == ["gemini-test"]


async def test_verification_requires_workspace_owner_before_provider_io(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = make_context("admin")
    catalog = AsyncMock()
    monkeypatch.setattr(workspaces, "discover_models", catalog)
    with pytest.raises(HTTPException) as exc:
        await workspaces.connect_workspace_ai(context.workspace.id, selection(), context, Mock())
    assert exc.value.status_code == 403
    catalog.assert_not_awaited()


async def test_verification_refuses_empty_stream_without_persisting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = make_context()
    monkeypatch.setattr(
        workspaces,
        "get_settings",
        lambda: Settings.model_validate({"rag_llm_external_authorized": True}),
    )
    monkeypatch.setattr(workspaces, "discover_models", AsyncMock(return_value=["claude-test"]))

    async def empty_stream(*args, **kwargs) -> AsyncIterator[ChatStreamEvent]:
        assert kwargs["settings"].rag_llm_max_retries == 0
        yield ChatStreamEvent("  ")

    monkeypatch.setattr(workspaces, "stream_chat", empty_stream)
    session = Mock()
    with pytest.raises(HTTPException) as exc:
        await workspaces.connect_workspace_ai(context.workspace.id, selection(), context, session)
    assert exc.value.detail["code"] == "WORKSPACE_AI_MODEL_NOT_VERIFIED"
    assert "mock-provider-key" not in str(exc.value)
    session.add.assert_not_called()


async def test_successful_setup_uses_only_synthetic_content_and_encrypted_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = make_context()
    monkeypatch.setattr(
        workspaces,
        "get_settings",
        lambda: Settings.model_validate({"rag_llm_external_authorized": True}),
    )
    monkeypatch.setattr(workspaces, "discover_models", AsyncMock(return_value=["claude-test"]))

    async def stream(messages, **kwargs) -> AsyncIterator[ChatStreamEvent]:
        assert messages == [ChatMessage("user", "Respond with the single word Ready.")]
        assert kwargs["workspace_model"].api_key == "mock-provider-key"
        yield ChatStreamEvent("Ready")
        yield ChatStreamEvent(
            "", ChatCompletion("Ready", "anthropic", "claude-test", 5, 1, 1, None)
        )

    encrypt = AsyncMock(return_value=("encrypted-blob", "v1"))
    monkeypatch.setattr(workspaces, "stream_chat", stream)
    monkeypatch.setattr(workspaces, "encrypt_credential_value", encrypt)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=context.workspace),
        add=Mock(),
        flush=AsyncMock(),
        commit=AsyncMock(),
    )

    async def set_id() -> None:
        session.add.call_args.args[0].id = uuid4()

    session.flush.side_effect = set_id
    response = await workspaces.connect_workspace_ai(
        context.workspace.id,
        selection(),
        context,
        session,
    )
    assert response["data"]["model"] == "claude-test"
    stored = [
        call.args[0]
        for call in session.add.call_args_list
        if isinstance(call.args[0], CredentialVersion)
    ][0]
    assert stored.workspace_id == context.workspace.id
    assert stored.encrypted_payload == "encrypted-blob"
    encrypt.assert_awaited_once_with(
        "mock-provider-key", context.workspace.id, stored.credential_id
    )
    assert "mock-provider-key" not in str(response)
    assert "mock-provider-key" not in str(context.workspace.settings)
    session.commit.assert_awaited_once()


async def test_owner_readiness_passes_and_inference_fails_closed_without_workspace_provider() -> (
    None
):
    context = make_context()
    response = await workspaces.get_workspace_onboarding_readiness(
        context.workspace.id,
        context,
        SimpleNamespace(scalar=AsyncMock(return_value=uuid4())),
    )
    assert response["data"] == {"ready": True, "blockers": []}
    with pytest.raises(ProviderConnectionError):
        await connection.load_workspace_model(
            Mock(),
            context.workspace.id,
            context.workspace.settings["workspace_setup"],
        )
    assert await connection.load_workspace_model(Mock(), context.workspace.id, {}) is None
    with pytest.raises(ValidationError):
        ProviderSelectionInput.model_validate(
            {
                "provider": "anthropic",
                "api_key": "mock-provider-key",
                "model": "claude-test",
                "authorize_test_inference": False,
            }
        )


async def test_disabled_or_cross_workspace_version_fails_without_global_fallback() -> None:
    workspace_id = uuid4()
    session = SimpleNamespace(scalar=AsyncMock(return_value=None))
    with pytest.raises(ProviderConnectionError, match="unavailable"):
        await connection.load_workspace_model(
            session,
            workspace_id,
            {
                "ai_selection": {
                    "credential_id": str(uuid4()),
                    "provider": "anthropic",
                    "model": "claude-test",
                    "verified_at": datetime.now(UTC).isoformat(),
                }
            },
        )
    query = str(session.scalar.call_args.args[0])
    assert "credentials.workspace_id" in query
    assert "credential_versions.workspace_id" in query
    assert "credentials.credential_type" in query


@pytest.mark.parametrize(
    ("provider", "model", "host"),
    [
        ("anthropic", "claude-test", "https://api.anthropic.com/v1/messages"),
        ("gemini", "gemini-test", "https://generativelanguage.googleapis.com/v1beta"),
        ("openai", "gpt-test", "https://api.openai.com/v1"),
    ],
)
async def test_answer_and_stream_use_workspace_only(
    provider,
    model,
    host,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = []

    async def provider_call(**kwargs):
        calls.append(kwargs)
        if kwargs.get("stream"):

            async def chunks():
                yield {"choices": [{"delta": {"content": "Ready"}}]}

            return chunks()
        return ModelResponse(choices=[Choices(message=Message(content="Ready"))])

    monkeypatch.setattr(providers, "_acompletion", provider_call)
    settings = Settings.model_validate(
        {
            "rag_llm_provider": "openai",
            "rag_llm_model": "gpt-global",
            "rag_llm_openai_api_key": "global-api-key",
            "rag_llm_external_authorized": True,
            "rag_llm_comparison_models": ["gpt-other"],
        }
    )
    workspace = WorkspaceModel(provider, model, "mock-provider-key")
    messages = [ChatMessage("user", "Question")]
    with pytest.raises(LLMProviderError, match="external_provider_not_authorized"):
        await providers.complete_chat(messages, settings=settings, workspace_model=workspace)
    with pytest.raises(LLMProviderError, match="model_not_authorized"):
        await providers.complete_chat(
            messages,
            settings=settings,
            workspace_model=workspace,
            model_override="gpt-other",
            external_content_authorized=True,
        )
    answer = await providers.complete_chat(
        messages,
        settings=settings,
        workspace_model=workspace,
        external_content_authorized=True,
    )
    events = [
        event
        async for event in providers.stream_chat(
            messages,
            settings=settings,
            workspace_model=workspace,
            external_content_authorized=True,
        )
    ]
    assert answer.model == model
    assert events[-1].completion.model == model
    assert len(calls) == 2
    assert all(call["api_key"] == "mock-provider-key" for call in calls)
    assert all(
        call["api_base"] == host and call["model"] == f"{provider}/{model}" for call in calls
    )


async def test_invalid_http_payload_is_redacted_before_provider_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app = create_app()
    route = next(
        route
        for route in app.routes
        if isinstance(route, APIRoute) and route.endpoint is workspaces.list_workspace_ai_models
    )
    context = make_context()
    app.dependency_overrides[route.dependant.dependencies[0].call] = lambda: context
    lookup = AsyncMock()
    monkeypatch.setattr(workspaces, "discover_models", lookup)
    bad_key = "private-input" * 100
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        response = await client.post(
            f"/api/v1/workspaces/{context.workspace.id}/onboarding/ai/models",
            json={"provider": "anthropic", "api_key": bad_key},
        )
    assert response.status_code == 422
    assert "private-input" not in response.text
    lookup.assert_not_awaited()
