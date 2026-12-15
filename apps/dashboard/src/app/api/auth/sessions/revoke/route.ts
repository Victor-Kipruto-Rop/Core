import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakServerIssuer,
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import { readAuthSession, revokeAuthSession } from "@/lib/auth/session-store";

function failure(status: number, code: string): NextResponse {
  return NextResponse.json(
    { error: code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function logoutUrl(origin: string): string {
  const issuer = getKeycloakServerIssuer();
  if (!issuer) return new URL("/", origin).href;
  const url = new URL(`${issuer}/protocol/openid-connect/logout`);
  url.searchParams.set("client_id", "data-platform-dashboard");
  url.searchParams.set("post_logout_redirect_uri", origin);
  return url.href;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const appOrigin = getPublicAppOrigin(request) ?? request.nextUrl.origin;
  if (request.headers.get("origin") !== appOrigin) {
    return failure(403, "REQUEST_ORIGIN_NOT_ALLOWED");
  }
  const cookieSessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!cookieSessionId) return failure(401, "AUTHENTICATION_REQUIRED");

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return failure(400, "INVALID_REQUEST");
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("session_id" in payload) ||
    typeof payload.session_id !== "string" ||
    !/^[A-Za-z0-9_-]{24}$/.test(payload.session_id)
  ) {
    return failure(400, "INVALID_SESSION_ID");
  }

  try {
    const currentSession = await readAuthSession(cookieSessionId);
    if (!currentSession) return failure(401, "AUTHENTICATION_REQUIRED");
    if (!currentSession.subject)
      return failure(409, "SESSION_UPGRADE_REQUIRED");
    const revoked = await revokeAuthSession(
      currentSession.subject,
      payload.session_id,
    );
    if (!revoked) return failure(404, "SESSION_NOT_FOUND");
    if (currentSession.recordId !== payload.session_id) {
      return NextResponse.json(
        { data: { revoked: true }, meta: {} },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const response = NextResponse.json(
      { data: { revoked: true, logout_url: logoutUrl(appOrigin) }, meta: {} },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(OIDC_COOKIE_NAMES.session, "", {
      httpOnly: true,
      secure: secureAuthCookie(appOrigin),
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    return response;
  } catch {
    return failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
  }
}
