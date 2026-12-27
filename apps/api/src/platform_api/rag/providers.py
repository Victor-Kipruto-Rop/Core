"""Centralized, authorization-aware LLM provider calls."""

import ipaddress
import logging
from collections.abc import AsyncIterable, AsyncIterator, Awaitable, Callable, Sequence
from dataclasses import dataclass
from time import perf_counter
from typing import Literal, Protocol, cast
from urllib.parse import urlsplit

import litellm
from litellm.exceptions import (
    APIConnectionError,
    APIError,
    AuthenticationError,
    RateLimitError,
    Timeout,
)
from litellm.types.utils import ModelResponse
from platform_shared import Settings, get_settings
from pydantic import BaseModel, ConfigDict, ValidationError

from .connection import WorkspaceModel

logger = logging.getLogger(__name__)


class LiteLLMPrivacyConfig(Protocol):
    telemetry: bool
    turn_off_message_logging: bool


litellm_config = cast(LiteLLMPrivacyConfig, litellm)
litellm_config.telemetry = False
litellm_config.turn_off_message_logging = True
_acompletion: Callable[..., Awaitable[object]] = cast(
    Callable[..., Awaitable[object]],
    litellm.acompletion,  # pyright: ignore[reportUnknownMemberType] -- LiteLLM leaves message types Unknown.
)

_WORKSPACE_API_BASES = {
    "anthropic": "https://api.anthropic.com/v1/messages",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "openai": "https://api.openai.com/v1",
}

MessageRole = Literal["system", "user", "assistant"]


@dataclass(frozen=True)
class ChatMessage:
    role: MessageRole
    content: str


@dataclass(frozen=True)
class ChatCompletion:
    content: str
    provider: str
    model: str
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: int
    response_id: str | None


@dataclass(frozen=True)
class ChatStreamEvent:
    content: str
    completion: ChatCompletion | None = None


class LLMProviderError(Exception):
    def __init__(self, code: str, *, retryable: bool = False) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable


class _ProviderMessage(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    content: str | None = None


class _ProviderChoice(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    message: _ProviderMessage


class _ProviderUsage(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    prompt_tokens: int | None = None
    completion_tokens: int | None = None


class _ProviderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str | None = None
    choices: list[_ProviderChoice]
    usage: _ProviderUsage | None = None


class _ProviderStreamDelta(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    content: str | None = None


class _ProviderStreamChoice(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    delta: _ProviderStreamDelta


class _ProviderStreamResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str | None = None
    choices: list[_ProviderStreamChoice]
    usage: _ProviderUsage | None = None


def _is_private_ollama_endpoint(url: str) -> bool:
    parsed_url = urlsplit(url)
    hostname = parsed_url.hostname
    if (
        parsed_url.scheme not in {"http", "https"}
        or hostname is None
        or parsed_url.username is not None
        or parsed_url.password is not None
    ):
        return False
    if hostname.casefold() in {"localhost", "ollama"} or hostname.casefold().endswith(
        (".internal", ".local", ".svc.cluster.local")
    ):
        return True
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        return False
    return address.is_private or address.is_loopback or address.is_link_local


def _model_response(
    response: object, *, provider: str, model: str, latency_ms: int
) -> ChatCompletion:
    if not isinstance(response, ModelResponse):
        raise LLMProviderError("invalid_provider_response")
    try:
        parsed = _ProviderResponse.model_validate(response)
    except ValidationError as exc:
        raise LLMProviderError("invalid_provider_response") from exc
    if not parsed.choices:
        raise LLMProviderError("invalid_provider_response")
    content = parsed.choices[0].message.content
    if not isinstance(content, str) or not content.strip():
        raise LLMProviderError("empty_provider_response")
    usage = parsed.usage
    return ChatCompletion(
        content=content.strip(),
        provider=provider,
        model=model,
        input_tokens=usage.prompt_tokens if usage else None,
        output_tokens=usage.completion_tokens if usage else None,
        latency_ms=latency_ms,
        response_id=parsed.id,
    )


async def complete_chat(
    messages: Sequence[ChatMessage],
    *,
    external_content_authorized: bool = False,
    model_override: str | None = None,
    settings: Settings | None = None,
    workspace_model: WorkspaceModel | None = None,
) -> ChatCompletion:
    """Call the configured provider without logging or implicitly exporting prompts."""
    config = settings or get_settings()
    provider = workspace_model.provider if workspace_model else config.rag_llm_provider
    model = workspace_model.model if workspace_model else config.rag_llm_model
    if not messages:
        raise LLMProviderError("empty_prompt")
    if provider is None or model is None or not model.strip():
        raise LLMProviderError("provider_not_configured")

    model_name = model.strip()
    if model_override is not None:
        selected_model = model_override.strip()
        allowed_models = (
            {model_name} if workspace_model else {model_name, *config.rag_llm_comparison_models}
        )
        if (
            not selected_model
            or selected_model not in allowed_models
            or selected_model.startswith(("openai/", "ollama_chat/"))
        ):
            raise LLMProviderError("model_not_authorized")
        model_name = selected_model
    selected_model_name = model_name
    api_key: str | None = None
    if workspace_model:
        if not config.rag_llm_external_authorized or not external_content_authorized:
            raise LLMProviderError("external_provider_not_authorized")
        api_key = workspace_model.api_key
        if not api_key:
            raise LLMProviderError("provider_credentials_unavailable")
        model_name = f"{provider}/{model_name}"
    elif provider == "openai":
        if not config.rag_llm_external_authorized or not external_content_authorized:
            raise LLMProviderError("external_provider_not_authorized")
        api_key = (
            config.rag_llm_openai_api_key.get_secret_value()
            if config.rag_llm_openai_api_key
            else ""
        )
        if not api_key:
            raise LLMProviderError("provider_credentials_unavailable")
        model_name = f"openai/{model_name}"
    else:
        if not _is_private_ollama_endpoint(config.rag_llm_ollama_url) and not (
            config.rag_llm_external_authorized and external_content_authorized
        ):
            raise LLMProviderError("external_provider_not_authorized")
        model_name = f"ollama_chat/{model_name}"

    started_at = perf_counter()
    try:
        common_arguments: dict[str, str | int | list[dict[str, str]]] = {
            "model": model_name,
            "messages": [
                {"role": message.role, "content": message.content} for message in messages
            ],
            "timeout": config.rag_llm_timeout_seconds,
            "max_tokens": config.rag_llm_max_output_tokens,
            "num_retries": config.rag_llm_max_retries,
        }
        if workspace_model:
            response = await _acompletion(
                **common_arguments,
                api_key=api_key,
                api_base=_WORKSPACE_API_BASES[workspace_model.provider],
            )
        elif provider == "openai":
            response = await _acompletion(**common_arguments, api_key=api_key)
        else:
            response = await _acompletion(
                **common_arguments,
                base_url=config.rag_llm_ollama_url,
            )
    except RateLimitError as exc:
        logger.warning(
            "RAG provider request was rate limited",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_rate_limited", retryable=True) from None
    except AuthenticationError as exc:
        logger.error(
            "RAG provider rejected configured credentials",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_authentication_failed") from None
    except (Timeout, APIConnectionError) as exc:
        logger.warning(
            "RAG provider is unavailable",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_unavailable", retryable=True) from None
    except APIError as exc:
        logger.error(
            "RAG provider request failed",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_request_failed") from None

    return _model_response(
        response,
        provider=provider,
        model=selected_model_name,
        latency_ms=round((perf_counter() - started_at) * 1000),
    )


async def stream_chat(
    messages: Sequence[ChatMessage],
    *,
    external_content_authorized: bool = False,
    model_override: str | None = None,
    settings: Settings | None = None,
    workspace_model: WorkspaceModel | None = None,
) -> AsyncIterator[ChatStreamEvent]:
    """Stream provider tokens and finish with persisted-call metadata."""
    config = settings or get_settings()
    provider = workspace_model.provider if workspace_model else config.rag_llm_provider
    model = workspace_model.model if workspace_model else config.rag_llm_model
    if not messages:
        raise LLMProviderError("empty_prompt")
    if provider is None or model is None or not model.strip():
        raise LLMProviderError("provider_not_configured")

    model_name = model.strip()
    if model_override is not None:
        selected_model = model_override.strip()
        allowed_models = (
            {model_name} if workspace_model else {model_name, *config.rag_llm_comparison_models}
        )
        if (
            not selected_model
            or selected_model not in allowed_models
            or selected_model.startswith(("openai/", "ollama_chat/"))
        ):
            raise LLMProviderError("model_not_authorized")
        model_name = selected_model
    selected_model_name = model_name
    api_key: str | None = None
    if workspace_model:
        if not config.rag_llm_external_authorized or not external_content_authorized:
            raise LLMProviderError("external_provider_not_authorized")
        api_key = workspace_model.api_key
        if not api_key:
            raise LLMProviderError("provider_credentials_unavailable")
        model_name = f"{provider}/{model_name}"
    elif provider == "openai":
        if not config.rag_llm_external_authorized or not external_content_authorized:
            raise LLMProviderError("external_provider_not_authorized")
        api_key = (
            config.rag_llm_openai_api_key.get_secret_value()
            if config.rag_llm_openai_api_key
            else ""
        )
        if not api_key:
            raise LLMProviderError("provider_credentials_unavailable")
        model_name = f"openai/{model_name}"
    else:
        if not _is_private_ollama_endpoint(config.rag_llm_ollama_url) and not (
            config.rag_llm_external_authorized and external_content_authorized
        ):
            raise LLMProviderError("external_provider_not_authorized")
        model_name = f"ollama_chat/{model_name}"

    common_arguments: dict[str, str | int | list[dict[str, str]]] = {
        "model": model_name,
        "messages": [{"role": message.role, "content": message.content} for message in messages],
        "timeout": config.rag_llm_timeout_seconds,
        "max_tokens": config.rag_llm_max_output_tokens,
        "num_retries": config.rag_llm_max_retries,
    }
    started_at = perf_counter()
    try:
        if workspace_model:
            response = await _acompletion(
                **common_arguments,
                api_key=api_key,
                api_base=_WORKSPACE_API_BASES[workspace_model.provider],
                stream=True,
                **({"stream_options": {"include_usage": True}} if provider == "openai" else {}),
            )
        elif provider == "openai":
            response = await _acompletion(
                **common_arguments,
                api_key=api_key,
                stream=True,
                stream_options={"include_usage": True},
            )
        else:
            response = await _acompletion(
                **common_arguments,
                base_url=config.rag_llm_ollama_url,
                stream=True,
            )
        if not isinstance(response, AsyncIterable):
            raise LLMProviderError("invalid_provider_response")
        stream = cast(AsyncIterable[object], response)

        collected = ""
        response_id: str | None = None
        usage: _ProviderUsage | None = None
        async for chunk in stream:
            try:
                parsed = _ProviderStreamResponse.model_validate(chunk)
            except ValidationError as exc:
                raise LLMProviderError("invalid_provider_response") from exc
            response_id = parsed.id or response_id
            usage = parsed.usage or usage
            if parsed.choices:
                content = parsed.choices[0].delta.content
                if content:
                    collected += content
                    yield ChatStreamEvent(content=content)
    except RateLimitError as exc:
        logger.warning(
            "RAG provider request was rate limited",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_rate_limited", retryable=True) from None
    except AuthenticationError as exc:
        logger.error(
            "RAG provider rejected configured credentials",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_authentication_failed") from None
    except (Timeout, APIConnectionError) as exc:
        logger.warning(
            "RAG provider is unavailable",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_unavailable", retryable=True) from None
    except APIError as exc:
        logger.error(
            "RAG provider request failed",
            extra={"provider": provider, "error_type": type(exc).__name__},
        )
        raise LLMProviderError("provider_request_failed") from None

    if not collected.strip():
        raise LLMProviderError("empty_provider_response")
    yield ChatStreamEvent(
        content="",
        completion=ChatCompletion(
            content=collected.strip(),
            provider=provider,
            model=selected_model_name,
            input_tokens=usage.prompt_tokens if usage else None,
            output_tokens=usage.completion_tokens if usage else None,
            latency_ms=round((perf_counter() - started_at) * 1000),
            response_id=response_id,
        ),
    )
