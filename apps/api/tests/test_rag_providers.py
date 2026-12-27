"""Provider boundary tests; these never contact external model services."""

import asyncio
from collections.abc import AsyncIterator

import litellm
import pytest
from litellm.types.utils import Choices, Message, ModelResponse, Usage
from platform_api.rag.providers import (
    ChatMessage,
    LLMProviderError,
    _is_private_ollama_endpoint,
    complete_chat,
    stream_chat,
)
from platform_shared import Settings


def test_provider_disables_sdk_message_logging() -> None:
    assert litellm.turn_off_message_logging is True


def _response() -> ModelResponse:
    return ModelResponse(
        id="local-test-response",
        model="test-model",
        choices=[
            Choices(
                index=0,
                finish_reason="stop",
                message=Message(role="assistant", content=" Grounded response "),
            )
        ],
        usage=Usage(prompt_tokens=5, completion_tokens=3, total_tokens=8),
    )


@pytest.mark.asyncio
async def test_unconfigured_provider_fails_without_calling_litellm(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reject_call(**kwargs: object) -> None:
        pytest.fail("Unconfigured provider must not be called")

    monkeypatch.setattr("platform_api.rag.providers._acompletion", reject_call)

    with pytest.raises(LLMProviderError, match="provider_not_configured") as error:
        await complete_chat(
            [ChatMessage(role="user", content="question")],
            settings=Settings.model_validate({"rag_llm_provider": None, "rag_llm_model": None}),
        )

    assert error.value.code == "provider_not_configured"


@pytest.mark.asyncio
async def test_openai_requires_global_and_request_level_external_authorization(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reject_call(**kwargs: object) -> None:
        pytest.fail(f"Unauthorized external request was attempted: {kwargs}")

    monkeypatch.setattr("platform_api.rag.providers._acompletion", reject_call)
    settings = Settings.model_validate(
        {
            "rag_llm_provider": "openai",
            "rag_llm_model": "gpt-4o-mini",
            "rag_llm_openai_api_key": "test-only",
            "rag_llm_external_authorized": True,
        }
    )

    with pytest.raises(LLMProviderError, match="external_provider_not_authorized"):
        await complete_chat(
            [ChatMessage(role="user", content="question")],
            settings=settings,
        )


@pytest.mark.asyncio
async def test_openai_without_credentials_fails_before_network_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reject_call(**kwargs: object) -> None:
        pytest.fail("Missing credentials must prevent provider calls")

    monkeypatch.setattr("platform_api.rag.providers._acompletion", reject_call)
    settings = Settings.model_validate(
        {
            "rag_llm_provider": "openai",
            "rag_llm_model": "gpt-4o-mini",
            "rag_llm_openai_api_key": None,
            "rag_llm_external_authorized": True,
        }
    )

    with pytest.raises(LLMProviderError, match="provider_credentials_unavailable"):
        await complete_chat(
            [ChatMessage(role="user", content="question")],
            external_content_authorized=True,
            settings=settings,
        )


@pytest.mark.asyncio
async def test_private_ollama_request_uses_configured_model_and_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_args: dict[str, object] = {}

    async def fake_acompletion(**kwargs: object) -> ModelResponse:
        call_args.update(kwargs)
        return _response()

    monkeypatch.setattr("platform_api.rag.providers._acompletion", fake_acompletion)
    settings = Settings.model_validate(
        {
            "rag_llm_provider": "ollama",
            "rag_llm_model": "qwen2.5:7b",
            "rag_llm_ollama_url": "http://ollama:11434/",
            "rag_llm_timeout_seconds": 12,
            "rag_llm_max_output_tokens": 256,
        }
    )

    result = await complete_chat(
        [ChatMessage(role="user", content="question")],
        settings=settings,
    )

    assert call_args["model"] == "ollama_chat/qwen2.5:7b"
    assert call_args["base_url"] == "http://ollama:11434"
    assert call_args["timeout"] == 12
    assert call_args["max_tokens"] == 256
    assert result.content == "Grounded response"
    assert result.input_tokens == 5
    assert result.output_tokens == 3
    assert result.provider == "ollama"


@pytest.mark.asyncio
async def test_comparison_model_override_requires_allowlisting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_args: dict[str, object] = {}

    async def fake_acompletion(**kwargs: object) -> ModelResponse:
        call_args.update(kwargs)
        return _response()

    monkeypatch.setattr("platform_api.rag.providers._acompletion", fake_acompletion)
    settings = Settings(
        rag_llm_provider="ollama",
        rag_llm_model="qwen2.5:7b",
        rag_llm_comparison_models=["llama3.1:8b"],
        rag_llm_ollama_url="http://ollama:11434",
        _env_file=None,
    )

    result = await complete_chat(
        [ChatMessage(role="user", content="question")],
        model_override="llama3.1:8b",
        settings=settings,
    )

    assert call_args["model"] == "ollama_chat/llama3.1:8b"
    assert result.model == "llama3.1:8b"
    with pytest.raises(LLMProviderError, match="model_not_authorized"):
        await complete_chat(
            [ChatMessage(role="user", content="question")],
            model_override="unlisted-model",
            settings=settings,
        )


@pytest.mark.asyncio
async def test_private_ollama_stream_returns_tokens_and_completion_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_args: dict[str, object] = {}

    async def fake_acompletion(**kwargs: object) -> object:
        call_args.update(kwargs)

        async def chunks():
            yield {"id": "stream-1", "choices": [{"delta": {"content": "Grounded "}}]}
            yield {"choices": [{"delta": {"content": "answer."}}]}
            yield {"choices": [], "usage": {"prompt_tokens": 9, "completion_tokens": 4}}

        return chunks()

    monkeypatch.setattr("platform_api.rag.providers._acompletion", fake_acompletion)
    settings = Settings(
        rag_llm_provider="ollama",
        rag_llm_model="qwen3",
        rag_llm_ollama_url="http://ollama:11434",
        _env_file=None,
    )

    events = [
        event
        async for event in stream_chat(
            [ChatMessage(role="user", content="question")],
            settings=settings,
        )
    ]

    assert call_args["stream"] is True
    assert [event.content for event in events[:-1]] == ["Grounded ", "answer."]
    assert events[-1].completion is not None
    assert events[-1].completion.content == "Grounded answer."
    assert events[-1].completion.input_tokens == 9
    assert events[-1].completion.output_tokens == 4


@pytest.mark.asyncio
async def test_cancelling_stream_closes_provider_iterator(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first_chunk_received = asyncio.Event()
    provider_stream_closed = asyncio.Event()

    async def fake_acompletion(**kwargs: object) -> object:
        async def chunks() -> AsyncIterator[object]:
            try:
                yield {"choices": [{"delta": {"content": "first"}}]}
                await asyncio.Event().wait()
            finally:
                provider_stream_closed.set()

        return chunks()

    monkeypatch.setattr("platform_api.rag.providers._acompletion", fake_acompletion)
    settings = Settings(
        rag_llm_provider="ollama",
        rag_llm_model="qwen3",
        rag_llm_ollama_url="http://ollama:11434",
        _env_file=None,
    )

    async def consume_stream() -> None:
        async for _event in stream_chat(
            [ChatMessage(role="user", content="question")],
            settings=settings,
        ):
            first_chunk_received.set()

    task = asyncio.create_task(consume_stream())
    await asyncio.wait_for(first_chunk_received.wait(), timeout=1)
    task.cancel()

    with pytest.raises(asyncio.CancelledError):
        await task

    assert provider_stream_closed.is_set()


@pytest.mark.asyncio
async def test_remote_ollama_requires_explicit_external_authorization(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reject_call(**kwargs: object) -> None:
        pytest.fail(f"Unauthorized remote Ollama request was attempted: {kwargs}")

    monkeypatch.setattr("platform_api.rag.providers._acompletion", reject_call)
    settings = Settings.model_validate(
        {
            "rag_llm_provider": "ollama",
            "rag_llm_model": "remote-model",
            "rag_llm_ollama_url": "https://models.example.test",
        }
    )

    with pytest.raises(LLMProviderError, match="external_provider_not_authorized"):
        await complete_chat(
            [ChatMessage(role="user", content="question")],
            settings=settings,
        )


@pytest.mark.parametrize("url", ["ftp://ollama:11434", "http://user:pass@ollama:11434"])
def test_ollama_rejects_invalid_private_endpoint(url: str) -> None:
    assert not _is_private_ollama_endpoint(url)
