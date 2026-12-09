import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakServerIssuer,
  getPublicAppOrigin,
  LEGACY_OIDC_COOKIE_NAMES,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import { deleteAuthSession } from "@/lib/auth/session-store";
import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  AUTH_NOTIFICATION_FLASH_PATH,
} from "@/lib/notifications/auth-flash";

function clearCookie(
  response: NextResponse,
  name: string,
  path: string,
  secure: boolean,
) {
  response.cookies.set(name, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: 0,
    path,
  });
}

export async function POST(request: NextRequest) {
  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  try {
    if (sessionId) {
      await deleteAuthSession(sessionId);
    }
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const issuer = getKeycloakServerIssuer();
  const appOrigin = getPublicAppOrigin(request) ?? request.nextUrl.origin;
  const logoutUrl = issuer
    ? new URL(`${issuer}/protocol/openid-connect/logout`)
    : new URL("/", appOrigin);
  if (issuer) {
    logoutUrl.searchParams.set("client_id", "data-platform-dashboard");
    logoutUrl.searchParams.set("post_logout_redirect_uri", appOrigin);
  }
  const response = NextResponse.redirect(logoutUrl);
  const secure = secureAuthCookie(appOrigin);
  clearCookie(response, OIDC_COOKIE_NAMES.session, "/", secure);
  clearCookie(response, LEGACY_OIDC_COOKIE_NAMES.accessToken, "/", secure);
  clearCookie(response, LEGACY_OIDC_COOKIE_NAMES.refreshToken, "/", secure);
  for (const name of [
    LEGACY_OIDC_COOKIE_NAMES.state,
    LEGACY_OIDC_COOKIE_NAMES.verifier,
    LEGACY_OIDC_COOKIE_NAMES.nonce,
    LEGACY_OIDC_COOKIE_NAMES.returnTo,
  ]) {
    clearCookie(response, name, "/api/auth/callback", secure);
  }
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("dp_oidc_tx_")) {
      clearCookie(response, cookie.name, "/api/auth/callback", secure);
    }
    if (cookie.name.startsWith(AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX)) {
      clearCookie(response, cookie.name, AUTH_NOTIFICATION_FLASH_PATH, secure);
    }
  }
  return response;
}
