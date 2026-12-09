import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakIssuer,
  getKeycloakServerIssuer,
  getPublicAppOrigin,
  OIDC_CALLBACK_PATH,
  OIDC_COOKIE_NAMES,
  oidcTransactionCookieName,
  safeReturnTo,
  type OidcTransaction,
} from "@/lib/auth/oidc";
import {
  AUTH_NOTIFICATION_FLASH_PATH,
  AUTH_NOTIFICATION_FLASH_TTL_SECONDS,
  createAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";

const clientId = "data-platform-dashboard";

type AuthFailureReason =
  | "configuration_error"
  | "expired_session"
  | "invalid_transaction"
  | "service_unavailable";

function isOidcTransaction(value: unknown): value is OidcTransaction {
  return (
    typeof value === "object" &&
    value !== null &&
    "state" in value &&
    typeof value.state === "string" &&
    "verifier" in value &&
    typeof value.verifier === "string" &&
    /^[A-Za-z0-9_-]{43,128}$/.test(value.verifier) &&
    "nonce" in value &&
    typeof value.nonce === "string" &&
    /^[A-Za-z0-9_-]{43,128}$/.test(value.nonce) &&
    "returnTo" in value &&
    typeof value.returnTo === "string"
  );
}

function readTransaction(value: string | undefined): OidcTransaction | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isOidcTransaction(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function classifyTokenError(value: unknown, status: number): AuthFailureReason {
  if (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "string"
  ) {
    if (value.error === "invalid_grant") return "expired_session";
    if (
      [
        "invalid_client",
        "unauthorized_client",
        "invalid_redirect_uri",
      ].includes(value.error)
    ) {
      return "configuration_error";
    }
    if (value.error === "temporarily_unavailable") return "service_unavailable";
  }
  if (status >= 500 || status === 429) return "service_unavailable";
  return "invalid_transaction";
}

function authFailure(
  request: NextRequest,
  reason: AuthFailureReason,
  cookieName: string | null,
  appOrigin: string,
  transaction?: OidcTransaction,
) {
  console.error("OIDC callback failed", { reason });
  const errorUrl = new URL("/auth/error", appOrigin);
  errorUrl.searchParams.set("reason", reason);
  if (transaction) {
    errorUrl.searchParams.set(
      "returnTo",
      safeReturnTo(transaction.returnTo, appOrigin),
    );
  }
  const response = NextResponse.redirect(errorUrl);
  if (cookieName) {
    response.cookies.set(cookieName, "", {
      maxAge: 0,
      path: OIDC_CALLBACK_PATH,
    });
  }
  return response;
}

function isTokenResponse(value: unknown): value is {
  access_token: string;
  refresh_token: string;
  id_token: string;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    "access_token" in value &&
    typeof value.access_token === "string" &&
    value.access_token.length > 0 &&
    "refresh_token" in value &&
    typeof value.refresh_token === "string" &&
    value.refresh_token.length > 0 &&
    "id_token" in value &&
    typeof value.id_token === "string" &&
    value.id_token.length > 0
  );
}

export async function GET(request: NextRequest) {
  const issuer = getKeycloakIssuer();
  const serverIssuer = getKeycloakServerIssuer();
  const appOrigin = getPublicAppOrigin(request);
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const cookieName = state ? oidcTransactionCookieName(state) : null;
  const transaction = cookieName
    ? readTransaction(request.cookies.get(cookieName)?.value)
    : null;
  if (!issuer || !serverIssuer || !appOrigin) {
    return authFailure(
      request,
      "configuration_error",
      cookieName,
      appOrigin ?? request.nextUrl.origin,
    );
  }
  if (!code || !state || !transaction || transaction.state !== state) {
    return authFailure(request, "invalid_transaction", cookieName, appOrigin);
  }

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(
      `${serverIssuer}/protocol/openid-connect/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code,
          redirect_uri: `${appOrigin}${OIDC_CALLBACK_PATH}`,
          code_verifier: transaction.verifier,
        }),
      },
    );
  } catch {
    return authFailure(
      request,
      "service_unavailable",
      cookieName,
      appOrigin,
      transaction,
    );
  }

  let tokenBody: unknown;
  try {
    tokenBody = await tokenResponse.json();
  } catch {
    return authFailure(
      request,
      tokenResponse.ok ? "service_unavailable" : "invalid_transaction",
      cookieName,
      appOrigin,
      transaction,
    );
  }
  if (!tokenResponse.ok) {
    return authFailure(
      request,
      classifyTokenError(tokenBody, tokenResponse.status),
      cookieName,
      appOrigin,
      transaction,
    );
  }
  if (!isTokenResponse(tokenBody)) {
    return authFailure(
      request,
      "invalid_transaction",
      cookieName,
      appOrigin,
      transaction,
    );
  }

  try {
    const jwks = createRemoteJWKSet(
      new URL(`${serverIssuer}/protocol/openid-connect/certs`),
    );
    const { payload } = await jwtVerify(tokenBody.id_token, jwks, {
      issuer,
      audience: clientId,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub", "nonce"],
    });
    if (payload.nonce !== transaction.nonce) {
      return authFailure(
        request,
        "invalid_transaction",
        cookieName,
        appOrigin,
        transaction,
      );
    }
  } catch (error) {
    return authFailure(
      request,
      error instanceof TypeError
        ? "service_unavailable"
        : "invalid_transaction",
      cookieName,
      appOrigin,
      transaction,
    );
  }

  const returnTo = safeReturnTo(transaction.returnTo, appOrigin);
  const notificationFlash = createAuthNotificationFlash(tokenBody.access_token);
  const destination = new URL(returnTo, appOrigin);
  destination.searchParams.set("authNotification", notificationFlash.eventId);
  const response = NextResponse.redirect(destination);
  response.cookies.set(OIDC_COOKIE_NAMES.accessToken, tokenBody.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 300,
    path: "/",
  });
  response.cookies.set(
    OIDC_COOKIE_NAMES.refreshToken,
    tokenBody.refresh_token,
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 1800,
      path: "/",
    },
  );
  response.cookies.set(notificationFlash.cookieName, notificationFlash.value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: AUTH_NOTIFICATION_FLASH_TTL_SECONDS,
    path: AUTH_NOTIFICATION_FLASH_PATH,
  });
  if (cookieName) {
    response.cookies.set(cookieName, "", {
      maxAge: 0,
      path: OIDC_CALLBACK_PATH,
    });
  }
  return response;
}
