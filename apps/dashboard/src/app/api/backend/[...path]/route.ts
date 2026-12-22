import { getServerEnvironment } from "@/lib/auth/server-environment";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import {
  deleteAuthSession,
  readAuthSession,
  updateAuthSession,
} from "@/lib/auth/session-store";
import type { AuthSession } from "@/lib/auth/session-store";
import { refreshOidcSession } from "@/lib/auth/token-refresh";

type RouteContext = { params: Promise<{ path: string[] }> };

const SAFE_ERRORS: Record<number, string> = {
  400: "The request could not be completed.",
  401: "Your session has expired. Sign in again to continue.",
  403: "You do not have permission to perform this action.",
  404: "The requested resource is unavailable.",
  409: "The resource has changed. Refresh and try again.",
  422: "Some information is invalid. Review the form and try again.",
  429: "Too many requests. Wait a moment and try again.",
  500: "The service encountered an unexpected error.",
  503: "The service is temporarily unavailable.",
};

function applySessionCookie(
  response: NextResponse,
  sessionId: string | null,
  expired: boolean,
  appOrigin: string,
): NextResponse {
  if (!sessionId && !expired) return response;
  response.cookies.set(OIDC_COOKIE_NAMES.session, sessionId ?? "", {
    httpOnly: true,
    secure: secureAuthCookie(appOrigin),
    sameSite: "lax",
    maxAge: expired ? 0 : 1800,
    path: "/",
  });
  return response;
}

const PLATFORM_MONITORING_READS = new Set([
  "services",
  "infrastructure",
  "slo",
  "alerts",
  "silences",
]);

function isPlatformMonitoringRoute(path: string[], method: string): boolean {
  if (path[0] !== "monitoring" || path[1] !== "platform") return false;
  if (method === "GET")
    return path.length === 3 && PLATFORM_MONITORING_READS.has(path[2]);
  if (method === "DELETE")
    return path.length === 4 && path[2] === "silences" && Boolean(path[3]);
  return (
    method === "POST" &&
    path.length === 5 &&
    path[2] === "alerts" &&
    Boolean(path[3]) &&
    (path[4] === "acknowledge" || path[4] === "silence")
  );
}

async function forward(
  request: NextRequest,
  { params }: RouteContext,
): Promise<NextResponse> {
  const { path } = await params;
  const method = request.method.toUpperCase();
  const storageStream =
    method === "GET" &&
    path.length === 6 &&
    path[0] === "workspaces" &&
    path[2] === "storage" &&
    path[3] === "objects" &&
    path[5] === "stream";
  const notificationStream =
    method === "GET" &&
    path.length === 4 &&
    path[0] === "workspaces" &&
    path[2] === "notifications" &&
    path[3] === "stream";
  const ragAnswerTurn =
    method === "POST" &&
    path.length === 6 &&
    path[0] === "workspaces" &&
    path[2] === "rag" &&
    path[3] === "conversations" &&
    path[5] === "turns";
  const ragAnswerTurnStream =
    method === "POST" &&
    path.length === 7 &&
    path[0] === "workspaces" &&
    path[2] === "rag" &&
    path[3] === "conversations" &&
    path[5] === "turns" &&
    path[6] === "stream";
  const eventStream = notificationStream || ragAnswerTurnStream;
  const upstreamTimeoutMs =
    ragAnswerTurn || ragAnswerTurnStream
      ? 175_000
      : storageStream || notificationStream
        ? 300_000
        : 15_000;
  const publicInvitationPreview =
    method === "POST" && path.join("/") === "invitations/preview";
  if (
    path.length === 0 ||
    (path[0] !== "health" &&
      !isPlatformMonitoringRoute(path, method) &&
      !["auth", "workspaces", "connectors", "users", "invitations"].includes(
        path[0],
      )) ||
    (path[0] === "health" && path.join("/") !== "health/ready") ||
    path.some(
      (segment) => segment === "." || segment === ".." || segment.includes("/"),
    )
  ) {
    return NextResponse.json({ message: "Invalid API path." }, { status: 400 });
  }

  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    return NextResponse.json(
      { message: "Method not allowed." },
      { status: 405 },
    );
  }

  const appOrigin = getPublicAppOrigin(request) ?? request.nextUrl.origin;
  if (method !== "GET" && request.headers.get("origin") !== appOrigin) {
    return NextResponse.json(
      { message: "Request origin is not allowed." },
      { status: 403 },
    );
  }

  const correlationId =
    request.headers
      .get("x-correlation-id")
      ?.match(/^[A-Za-z0-9._-]{1,128}$/)?.[0] ?? randomUUID();
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(OIDC_COOKIE_NAMES.session)?.value ?? null;
  let authSession: AuthSession | null = null;
  if (sessionId) {
    try {
      authSession = await readAuthSession(sessionId);
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "AUTHENTICATION_STORE_UNAVAILABLE",
            message: SAFE_ERRORS[503],
            details: [],
          },
          meta: { request_id: correlationId },
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  const accessToken = authSession?.accessToken;
  let appEnvironment;
  try {
    appEnvironment = getServerEnvironment();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "AUTHENTICATION_CONFIGURATION_ERROR",
          message: SAFE_ERRORS[503],
          details: [],
        },
        meta: { request_id: correlationId },
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (
    !accessToken &&
    appEnvironment !== "development" &&
    !publicInvitationPreview
  ) {
    return applySessionCookie(
      NextResponse.json(
        {
          error: {
            code: "AUTHENTICATION_REQUIRED",
            message: SAFE_ERRORS[401],
            details: [],
          },
          meta: { request_id: correlationId },
        },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      ),
      null,
      sessionId !== null,
      appOrigin,
    );
  }

  const baseUrl =
    process.env.API_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ||
    (appEnvironment === "development" ? "http://localhost:8000" : "");
  let upstreamUrl: URL;
  try {
    upstreamUrl = new URL(baseUrl);
  } catch {
    return NextResponse.json(
      {
        message: "The API server is not configured.",
        meta: { request_id: correlationId },
      },
      { status: 503 },
    );
  }
  upstreamUrl.pathname =
    path[0] === "health"
      ? "/health/ready"
      : `/api/v1/${path.map(encodeURIComponent).join("/")}`;
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers({
    Accept: "application/json",
    "X-Correlation-ID": correlationId,
  });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  let upstream: Response;
  let refreshedSessionId: string | null = null;
  let expiredSession = false;
  const requestBody =
    method === "GET" ? undefined : await request.arrayBuffer();
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: requestBody,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "API_UNAVAILABLE",
          message: SAFE_ERRORS[503],
          details: [],
        },
        meta: { request_id: correlationId },
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (upstream.status === 401) {
    if (sessionId && authSession) {
      const refreshed = await refreshOidcSession(authSession);
      if (refreshed.status === "unavailable") {
        return NextResponse.json(
          {
            error: {
              code: "AUTHENTICATION_SERVICE_UNAVAILABLE",
              message: SAFE_ERRORS[503],
              details: [],
            },
            meta: { request_id: correlationId },
          },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (refreshed.status === "invalid_response") {
        return NextResponse.json(
          {
            error: {
              code: "AUTHENTICATION_INVALID_RESPONSE",
              message: SAFE_ERRORS[503],
              details: [],
            },
            meta: { request_id: correlationId },
          },
          { status: 502, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (refreshed.status === "expired") {
        try {
          await deleteAuthSession(sessionId);
          expiredSession = true;
        } catch {
          return NextResponse.json(
            {
              error: {
                code: "AUTHENTICATION_STORE_UNAVAILABLE",
                message: SAFE_ERRORS[503],
                details: [],
              },
              meta: { request_id: correlationId },
            },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      } else {
        try {
          const saved = await updateAuthSession(sessionId, refreshed.session);
          if (!saved) {
            expiredSession = true;
          } else {
            authSession = refreshed.session;
            refreshedSessionId = sessionId;
            headers.set(
              "Authorization",
              `Bearer ${refreshed.session.accessToken}`,
            );
            upstream = await fetch(upstreamUrl, {
              method,
              headers,
              body: requestBody,
              cache: "no-store",
              redirect: "manual",
              signal: AbortSignal.timeout(upstreamTimeoutMs),
            }).catch(() => upstream);
          }
        } catch {
          return NextResponse.json(
            {
              error: {
                code: "AUTHENTICATION_STORE_UNAVAILABLE",
                message: SAFE_ERRORS[503],
                details: [],
              },
              meta: { request_id: correlationId },
            },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      }
    }
  }

  const responseHeaders = new Headers({
    "Cache-Control": "no-store",
    "X-Correlation-ID": correlationId,
  });
  const upstreamRequestId = upstream.headers.get("x-correlation-id");
  if (upstreamRequestId)
    responseHeaders.set("X-Correlation-ID", upstreamRequestId);

  if (upstream.status === 204) {
    return applySessionCookie(
      new NextResponse(null, { status: 204, headers: responseHeaders }),
      refreshedSessionId,
      expiredSession,
      appOrigin,
    );
  }

  const upstreamContentType = upstream.headers.get("content-type") ?? "";
  if (
    !upstreamContentType.includes("application/json") &&
    !(
      storageStream &&
      upstream.ok &&
      upstreamContentType.includes("application/octet-stream")
    ) &&
    !(
      eventStream &&
      upstream.ok &&
      upstreamContentType.includes("text/event-stream")
    )
  ) {
    return applySessionCookie(
      NextResponse.json(
        {
          error: {
            code: "INVALID_API_RESPONSE",
            message: SAFE_ERRORS[503],
            details: [],
          },
          meta: { request_id: correlationId },
        },
        { status: 502, headers: responseHeaders },
      ),
      refreshedSessionId,
      expiredSession,
      appOrigin,
    );
  }

  if (!upstream.ok) {
    let upstreamPayload: unknown = null;
    if (upstreamContentType.includes("application/json")) {
      try {
        upstreamPayload = await upstream.json();
      } catch {
        upstreamPayload = null;
      }
    }
    if (
      typeof upstreamPayload === "object" &&
      upstreamPayload !== null &&
      "error" in upstreamPayload
    ) {
      return applySessionCookie(
        NextResponse.json(upstreamPayload, {
          status: upstream.status,
          headers: responseHeaders,
        }),
        refreshedSessionId,
        expiredSession,
        appOrigin,
      );
    }
    return applySessionCookie(
      NextResponse.json(
        {
          error: {
            code: `API_HTTP_${upstream.status}`,
            message:
              SAFE_ERRORS[upstream.status] ??
              "The request could not be completed.",
            details: [],
          },
          meta: { request_id: upstreamRequestId ?? correlationId },
        },
        { status: upstream.status, headers: responseHeaders },
      ),
      refreshedSessionId,
      expiredSession,
      appOrigin,
    );
  }

  if (
    eventStream &&
    upstream.body &&
    upstreamContentType.includes("text/event-stream")
  ) {
    responseHeaders.set("Content-Type", "text/event-stream; charset=utf-8");
    responseHeaders.set("Cache-Control", "no-cache, no-transform");
    responseHeaders.set("X-Accel-Buffering", "no");
    return applySessionCookie(
      new NextResponse(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      }),
      refreshedSessionId,
      expiredSession,
      appOrigin,
    );
  }

  if (
    storageStream &&
    upstream.body &&
    upstreamContentType.includes("application/octet-stream")
  ) {
    responseHeaders.set("Content-Type", "application/octet-stream");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    const disposition = upstream.headers.get("content-disposition");
    if (disposition) responseHeaders.set("Content-Disposition", disposition);
    return applySessionCookie(
      new NextResponse(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      }),
      refreshedSessionId,
      expiredSession,
      appOrigin,
    );
  }

  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  return applySessionCookie(
    new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: responseHeaders,
    }),
    refreshedSessionId,
    expiredSession,
    appOrigin,
  );
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
