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

function sessionCookie(
  response: NextResponse,
  sessionId: string,
  request: NextRequest,
): NextResponse {
  response.cookies.set(OIDC_COOKIE_NAMES.session, sessionId, {
    httpOnly: true,
    secure: secureAuthCookie(
      getPublicAppOrigin(request) ?? request.nextUrl.origin,
    ),
    sameSite: "lax",
    maxAge: 1800,
    path: "/",
  });
  return response;
}

function expiredResponse(request: NextRequest): NextResponse {
  const response = NextResponse.json(
    { error: "AUTHENTICATION_EXPIRED" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(OIDC_COOKIE_NAMES.session, "", {
    httpOnly: true,
    secure: secureAuthCookie(
      getPublicAppOrigin(request) ?? request.nextUrl.origin,
    ),
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}

export async function POST(request: NextRequest) {
  const appOrigin = getPublicAppOrigin(request) ?? request.nextUrl.origin;
  if (request.headers.get("origin") !== appOrigin) {
    return NextResponse.json(
      { error: "REQUEST_ORIGIN_NOT_ALLOWED" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!sessionId) {
    return NextResponse.json(
      { error: "AUTHENTICATION_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let session: AuthSession | null;
  try {
    session = await readAuthSession(sessionId);
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!session) return expiredResponse(request);

  const result = await refreshOidcSession(session);
  if (result.status === "unavailable") {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (result.status === "invalid_response") {
    return NextResponse.json(
      { error: "AUTHENTICATION_INVALID_RESPONSE" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (result.status === "expired") {
    try {
      await deleteAuthSession(sessionId);
    } catch {
      return NextResponse.json(
        { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return expiredResponse(request);
  }

  try {
    const saved = await updateAuthSession(sessionId, result.session);
    if (!saved) return expiredResponse(request);
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return sessionCookie(
    NextResponse.json(
      { data: { refreshed: true }, meta: {} },
      { headers: { "Cache-Control": "no-store" } },
    ),
    sessionId,
    request,
  );
}
