import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakServerIssuer,
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import {
  readAuthSession,
  revokeAllAuthSessions,
} from "@/lib/auth/session-store";

function failure(status: number, code: string): NextResponse {
  return NextResponse.json(
    { error: code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const appOrigin = getPublicAppOrigin(request) ?? request.nextUrl.origin;
  if (request.headers.get("origin") !== appOrigin) {
    return failure(403, "REQUEST_ORIGIN_NOT_ALLOWED");
  }
  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!sessionId) return failure(401, "AUTHENTICATION_REQUIRED");

  try {
    const session = await readAuthSession(sessionId);
    if (!session) return failure(401, "AUTHENTICATION_REQUIRED");
    if (!session.subject) return failure(409, "SESSION_UPGRADE_REQUIRED");
    await revokeAllAuthSessions(session.subject);
  } catch {
    return failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
  }

  const issuer = getKeycloakServerIssuer();
  const logoutUrl = issuer
    ? new URL(`${issuer}/protocol/openid-connect/logout`)
    : new URL("/", appOrigin);
  if (issuer) {
    logoutUrl.searchParams.set("client_id", "data-platform-dashboard");
    logoutUrl.searchParams.set("post_logout_redirect_uri", appOrigin);
  }
  const response = NextResponse.json(
    { data: { logout_url: logoutUrl.href }, meta: {} },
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
}
