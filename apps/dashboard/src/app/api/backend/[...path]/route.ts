import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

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

async function refreshSession(
  refreshToken: string,
  origin: string,
): Promise<{ accessToken: string; refreshToken: string } | null> {
  const issuer = process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER?.replace(/\/+$/, "");
  if (!issuer) return null;

  try {
    const tokenResponse = await fetch(
      `${issuer}/protocol/openid-connect/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: "data-platform-dashboard",
          refresh_token: refreshToken,
          redirect_uri: `${origin}/api/auth/callback`,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!tokenResponse.ok) return null;
    const tokens = (await tokenResponse.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    if (!tokens.access_token) return null;
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? refreshToken,
    };
  } catch {
    return null;
  }
}

function applyRefreshedSession(
  response: NextResponse,
  session: { accessToken: string; refreshToken: string } | null,
): NextResponse {
  if (!session) return response;
  response.cookies.set("dp_access", session.accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 300,
    path: "/",
  });
  response.cookies.set("dp_refresh", session.refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1800,
    path: "/",
  });
  return response;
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
  const publicInvitationPreview =
    method === "POST" && path.join("/") === "invitations/preview";
  if (
    path.length === 0 ||
    (path[0] !== "health" &&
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

  if (!["GET", "POST", "PATCH", "DELETE"].includes(method)) {
    return NextResponse.json(
      { message: "Method not allowed." },
      { status: 405 },
    );
  }

  if (
    method !== "GET" &&
    request.headers.get("origin") !== request.nextUrl.origin
  ) {
    return NextResponse.json(
      { message: "Request origin is not allowed." },
      { status: 403 },
    );
  }

  const correlationId =
    request.headers
      .get("x-correlation-id")
      ?.match(/^[A-Za-z0-9._-]{1,128}$/)?.[0] ?? randomUUID();
  const session = await cookies();
  const accessToken = session.get("dp_access")?.value;
  const appEnvironment =
    process.env.APP_ENV ?? process.env.NEXT_PUBLIC_APP_ENV ?? "development";

  if (
    !accessToken &&
    appEnvironment !== "development" &&
    !publicInvitationPreview
  ) {
    return NextResponse.json(
      {
        error: {
          code: "AUTHENTICATION_REQUIRED",
          message: SAFE_ERRORS[401],
          details: [],
        },
        meta: { request_id: correlationId },
      },
      { status: 401, headers: { "Cache-Control": "no-store" } },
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
  let refreshedSession: { accessToken: string; refreshToken: string } | null =
    null;
  const requestBody =
    method === "GET" ? undefined : await request.arrayBuffer();
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: requestBody,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(storageStream ? 300_000 : 15_000),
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
    const refreshToken = session.get("dp_refresh")?.value;
    if (refreshToken) {
      const refreshed = await refreshSession(
        refreshToken,
        request.nextUrl.origin,
      );
      if (refreshed) {
        refreshedSession = refreshed;
        headers.set("Authorization", `Bearer ${refreshed.accessToken}`);
        upstream = await fetch(upstreamUrl, {
          method,
          headers,
          body: requestBody,
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(storageStream ? 300_000 : 15_000),
        }).catch(() => upstream);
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
    return applyRefreshedSession(
      new NextResponse(null, { status: 204, headers: responseHeaders }),
      refreshedSession,
    );
  }

  const upstreamContentType = upstream.headers.get("content-type") ?? "";
  if (
    !upstreamContentType.includes("application/json") &&
    !(
      storageStream &&
      upstream.ok &&
      upstreamContentType.includes("application/octet-stream")
    )
  ) {
    return applyRefreshedSession(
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
      refreshedSession,
    );
  }

  if (!upstream.ok) {
    return applyRefreshedSession(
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
      refreshedSession,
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
    return applyRefreshedSession(
      new NextResponse(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      }),
      refreshedSession,
    );
  }

  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  return applyRefreshedSession(
    new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: responseHeaders,
    }),
    refreshedSession,
  );
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
