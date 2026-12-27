import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import cast

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from platform_schemas import ApiError, VersionResponse
from platform_schemas.api import ApiErrorPayload, ErrorMeta
from platform_shared import configure_logging, get_settings
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import Response

from .api.router import router as api_router
from .api.v1.endpoints.contact import router as contact_router
from .api.v1.endpoints.docs_feedback import router as docs_feedback_router
from .core.exceptions import PlatformError
from .database.engine import dispose_engine, engine
from .middleware.correlation import CorrelationIdMiddleware
from .monitoring.metrics import MetricsServer, RequestMetricsMiddleware, start_metrics_server
from .monitoring.telemetry import configure_api_telemetry, flush_telemetry, instrument_api_requests
from .routes.health import router as health_router

HTTP_ERROR_MESSAGES = {
    400: ("BAD_REQUEST", "The request could not be processed."),
    401: ("AUTHENTICATION_REQUIRED", "Authentication is required."),
    403: ("ACCESS_DENIED", "You do not have permission to perform this action."),
    404: ("RESOURCE_NOT_FOUND", "The requested resource is unavailable."),
    409: ("RESOURCE_CONFLICT", "This operation conflicts with the current resource state."),
    413: ("PAYLOAD_TOO_LARGE", "The request is too large."),
    422: ("VALIDATION_ERROR", "Request validation failed."),
    429: ("RATE_LIMIT_EXCEEDED", "Too many requests. Please try again later."),
    500: ("INTERNAL_SERVER_ERROR", "An unexpected error occurred."),
    502: ("SERVICE_UNAVAILABLE", "A service is temporarily unavailable."),
    503: ("SERVICE_UNAVAILABLE", "The service is temporarily unavailable."),
    504: ("REQUEST_TIMEOUT", "The request timed out. Please try again."),
}


@asynccontextmanager
async def lifespan(_application: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(
        settings.log_level,
        settings.app_env,
        settings.app_name,
        secrets=(
            settings.postgres_password.get_secret_value(),
            settings.s3_access_key.get_secret_value(),
            settings.s3_secret_key.get_secret_value(),
            settings.database_url or "",
            settings.redis_url or "",
            settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else "",
            settings.embedding_openai_api_key.get_secret_value()
            if settings.embedding_openai_api_key
            else "",
            settings.rag_llm_openai_api_key.get_secret_value()
            if settings.rag_llm_openai_api_key
            else "",
        ),
    )
    logger = logging.getLogger("platform_api")
    logger.info("Starting %s", settings.app_name, extra={"environment": settings.app_env})
    metrics_server: MetricsServer | None = None
    if settings.metrics_enabled:
        try:
            metrics_server = start_metrics_server(settings.metrics_host, settings.metrics_port)
        except OSError as exc:
            logger.error("Metrics endpoint could not start (%s)", type(exc).__name__)
    log_handler = None
    try:
        log_handler = configure_api_telemetry(
            settings,
            engine,
            (
                settings.postgres_password.get_secret_value(),
                settings.s3_access_key.get_secret_value(),
                settings.s3_secret_key.get_secret_value(),
                settings.database_url or "",
                settings.redis_url or "",
                settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else "",
                settings.embedding_openai_api_key.get_secret_value()
                if settings.embedding_openai_api_key
                else "",
                settings.rag_llm_openai_api_key.get_secret_value()
                if settings.rag_llm_openai_api_key
                else "",
            ),
        )
    except (OSError, RuntimeError, ValueError) as exc:
        logger.error("OpenTelemetry initialization failed (%s)", type(exc).__name__)
    try:
        yield
    finally:
        if log_handler is not None:
            logging.getLogger().removeHandler(log_handler)
            log_handler.close()
        flush_telemetry()
        if metrics_server is not None:
            metrics_server[0].shutdown()
            metrics_server[0].server_close()
            metrics_server[1].join(timeout=1)
        await dispose_engine()
        logger.info("Shutting down %s", settings.app_name, extra={"environment": settings.app_env})


def error_response(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    details: list[object] | None = None,
) -> JSONResponse:
    correlation_id = getattr(request.state, "correlation_id", "unknown")
    error = ApiError(
        error=ApiErrorPayload(code=code, message=message, details=details or []),
        meta=ErrorMeta(request_id=str(correlation_id)),
    )
    return JSONResponse(status_code=status_code, content=error.model_dump())


def _is_public_status_read(request: Request) -> bool:
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        return False

    segments = request.url.path.strip("/").split("/")
    return segments in (
        ["api", "v1", "status"],
        ["api", "v1", "status", "summary"],
    ) or (
        len(segments) == 6
        and segments[:4] == ["api", "v1", "status", "services"]
        and bool(segments[4])
        and segments[5] == "uptime"
    )


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        description=settings.app_description,
        version=settings.app_version,
        docs_url="/docs",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )
    application.add_middleware(RequestMetricsMiddleware)
    application.add_middleware(CorrelationIdMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "HEAD", "OPTIONS"],
        allow_headers=["Accept", "Authorization", "Content-Type", "X-Correlation-ID"],
    )

    @application.middleware("http")
    async def restrict_production_admin_api(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if (
            settings.app_env == "production"
            and request.url.path.startswith("/api/v1/")
            and request.method not in {"GET", "HEAD", "OPTIONS"}
            and not settings.admin_api_enabled
            and request.url.path != "/api/v1/contact"
        ):
            return JSONResponse(
                status_code=403,
                content={
                    "error": {
                        "code": "ADMIN_API_DISABLED",
                        "message": "Mutating administrative APIs are disabled in production.",
                        "details": [],
                    },
                    "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
                },
            )
        return await call_next(request)

    @application.middleware("http")
    async def protect_api_routes(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if (
            settings.app_env == "production"
            and request.url.path.startswith("/api/v1/")
            and not request.url.path.startswith("/api/v1/auth/")
            and not _is_public_status_read(request)
            and request.url.path != "/api/v1/contact"
        ):
            authorization = request.headers.get("Authorization")
            api_key = request.headers.get("X-API-Key")
            if not authorization and not api_key:
                return JSONResponse(
                    status_code=401,
                    content={
                        "error": {
                            "code": "AUTHENTICATION_REQUIRED",
                            "message": "Authentication is required.",
                            "details": [],
                        },
                        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
                    },
                )
        return await call_next(request)

    @application.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code, message = HTTP_ERROR_MESSAGES.get(
            exc.status_code,
            ("HTTP_ERROR", "The request could not be completed."),
        )
        if isinstance(exc.detail, dict):
            provider_code = cast(dict[str, object], exc.detail).get("code")
            if isinstance(provider_code, str) and provider_code.isupper():
                code = provider_code
        return error_response(request, exc.status_code, code, message)

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        del exc
        code, message = HTTP_ERROR_MESSAGES[422]
        return error_response(request, 422, code, message)

    @application.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        correlation_id = getattr(request.state, "correlation_id", "unknown")
        logging.getLogger("platform_api").exception(
            "Unhandled exception",
            extra={"correlation_id": correlation_id},
        )
        code, message = HTTP_ERROR_MESSAGES[500]
        return error_response(request, 500, code, message)

    @application.exception_handler(PlatformError)
    async def platform_error(request: Request, exc: PlatformError) -> JSONResponse:
        return error_response(
            request,
            exc.status_code,
            exc.code,
            exc.message,
            exc.details,
        )

    application.include_router(health_router)
    application.include_router(api_router)
    application.include_router(docs_feedback_router)
    application.include_router(contact_router)

    @application.get("/", tags=["root"])
    async def root() -> dict[str, str]:
        return {"name": settings.app_name, "status": "running"}

    @application.get("/api/v1/version", response_model=VersionResponse, tags=["version"])
    async def version() -> VersionResponse:
        return VersionResponse(
            name=settings.app_name,
            version=settings.app_version,
            environment=settings.app_env,
        )

    @application.middleware("http")
    async def security_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return response

    try:
        instrument_api_requests(application, settings)
    except (OSError, RuntimeError, ValueError) as exc:
        logging.getLogger("platform_api").error(
            "OpenTelemetry request instrumentation failed (%s)", type(exc).__name__
        )
    return application


app = create_app()
