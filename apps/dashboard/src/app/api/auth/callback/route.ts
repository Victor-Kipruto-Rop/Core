import { getServerEnvironment } from "@/lib/auth/server-environment";
import { randomUUID } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakIssuer,
  getKeycloakServerIssuer,
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  LEGACY_OIDC_COOKIE_NAMES,
  OIDC_CALLBACK_PATH,
  safeReturnTo,
  secureAuthCookie,
  type OidcTransaction,
} from "@/lib/auth/oidc";
import {
  consumeOidcTransaction,
  createAuthSession,
} from "@/lib/auth/session-store";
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
  | "service_unavailable"
  | "email_verification_required"
  | "account_disabled"
  | "account_conflict"
  | "provider_cancelled"
  | "provider_unavailable";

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
  legacyTransactionCookie: string | null,
  appOrigin: string,
  transaction?: OidcTransaction,
  stage?: string,
) {
  console.error("OIDC callback failed", {
    reason,
    ...(stage ? { stage } : {}),
  });
  const errorUrl = new URL("/auth/error", appOrigin);
  errorUrl.searchParams.set("reason", reason);
  if (transaction) {
    errorUrl.searchParams.set(
      "returnTo",
      safeReturnTo(transaction.returnTo, appOrigin),
    );
  }
  const response = NextResponse.redirect(errorUrl);
  if (legacyTransactionCookie) {
    response.cookies.set(legacyTransactionCookie, "", {
      maxAge: 0,
      path: OIDC_CALLBACK_PATH,
    });
  }
  return response;
}

function isProvisioningResponse(
  value: unknown,
): value is { data: { user: object; workspaces: unknown[] } } {
  return (
    typeof value === "object" &&
    value !== null &&
    "data" in value &&
    typeof value.data === "object" &&
    value.data !== null &&
    "user" in value.data &&
    typeof value.data.user === "object" &&
    value.data.user !== null &&
    "workspaces" in value.data &&
    Array.isArray(value.data.workspaces)
  );
}

async function provisionIdentity(
  accessToken: string,
): Promise<AuthFailureReason | null> {
  let appEnvironment;
  try {
    appEnvironment = getServerEnvironment();
  } catch {
    return "configuration_error";
  }
  const configuredApiUrl =
    process.env.API_BASE_URL?.trim() ||
    (appEnvironment === "development"
      ? process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "http://localhost:8000"
      : "");
  let provisionUrl: URL;
  try {
    if (!configuredApiUrl) return "service_unavailable";
    provisionUrl = new URL("/api/v1/auth/provision", configuredApiUrl);
  } catch {
    console.error("OIDC identity provisioning failed", {
      stage: "api_url",
    });
    return "service_unavailable";
  }

  let response: Response;
  try {
    response = await fetch(provisionUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        "X-Correlation-ID": randomUUID(),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    console.error("OIDC identity provisioning failed", {
      stage: "api_request",
    });
    return "service_unavailable";
  }
  if (!response.ok) {
    console.error("OIDC identity provisioning failed", {
      stage: "api_response",
      status: response.status,
    });
    if (response.status === 403) return "account_disabled";
    if (response.status === 409) return "account_conflict";
    return "service_unavailable";
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    console.error("OIDC identity provisioning failed", {
      stage: "api_response_body",
    });
    return "service_unavailable";
  }
  if (!isProvisioningResponse(payload)) {
    console.error("OIDC identity provisioning failed", {
      stage: "api_response_shape",
    });
    return "service_unavailable";
  }
  return null;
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
  const providerError = request.nextUrl.searchParams.get("error");
  const legacyTransactionCookie =
    state && /^[A-Za-z0-9_-]{32}$/.test(state) ? `dp_oidc_tx_${state}` : null;
  if (!appOrigin) {
    return NextResponse.json(
      { error: "AUTHENTICATION_CONFIGURATION_ERROR" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!issuer || !serverIssuer) {
    return authFailure(
      request,
      "configuration_error",
      legacyTransactionCookie,
      appOrigin,
    );
  }
  let transaction: OidcTransaction | null = null;
  if (state && /^[A-Za-z0-9_-]{32}$/.test(state)) {
    try {
      transaction = await consumeOidcTransaction(state);
    } catch {
      return authFailure(
        request,
        "service_unavailable",
        legacyTransactionCookie,
        appOrigin,
        undefined,
        "oidc_transaction_store",
      );
    }
  }
  if (providerError === "access_denied") {
    return authFailure(
      request,
      "provider_cancelled",
      legacyTransactionCookie,
      appOrigin,
      transaction ?? undefined,
    );
  }
  if (
    providerError === "temporarily_unavailable" ||
    providerError === "server_error"
  ) {
    return authFailure(
      request,
      "provider_unavailable",
      legacyTransactionCookie,
      appOrigin,
      transaction ?? undefined,
    );
  }
  if (
    !code ||
    !state ||
    !transaction ||
    !isOidcTransaction(transaction) ||
    transaction.state !== state
  ) {
    return authFailure(
      request,
      "invalid_transaction",
      legacyTransactionCookie,
      appOrigin,
    );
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
      legacyTransactionCookie,
      appOrigin,
      transaction,
      "token_exchange_request",
    );
  }

  let tokenBody: unknown;
  try {
    tokenBody = await tokenResponse.json();
  } catch {
    return authFailure(
      request,
      tokenResponse.ok ? "service_unavailable" : "invalid_transaction",
      legacyTransactionCookie,
      appOrigin,
      transaction,
      "token_exchange_response_body",
    );
  }
  if (!tokenResponse.ok) {
    return authFailure(
      request,
      classifyTokenError(tokenBody, tokenResponse.status),
      legacyTransactionCookie,
      appOrigin,
      transaction,
      "token_exchange_rejected",
    );
  }
  if (!isTokenResponse(tokenBody)) {
    return authFailure(
      request,
      "invalid_transaction",
      legacyTransactionCookie,
      appOrigin,
      transaction,
    );
  }

  let principal: { issuer: string; subject: string };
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
    if (
      payload.nonce !== transaction.nonce ||
      payload.iss !== issuer ||
      !payload.sub?.trim()
    ) {
      return authFailure(
        request,
        "invalid_transaction",
        legacyTransactionCookie,
        appOrigin,
        transaction,
      );
    }
    principal = { issuer: payload.iss, subject: payload.sub };
    if (payload.email_verified === false) {
      return authFailure(
        request,
        "email_verification_required",
        legacyTransactionCookie,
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
      legacyTransactionCookie,
      appOrigin,
      transaction,
      "id_token_verification",
    );
  }

  const provisioningFailure = await provisionIdentity(tokenBody.access_token);
  if (provisioningFailure) {
    return authFailure(
      request,
      provisioningFailure,
      legacyTransactionCookie,
      appOrigin,
      transaction,
    );
  }

  let sessionId: string;
  try {
    sessionId = await createAuthSession(
      {
        accessToken: tokenBody.access_token,
        refreshToken: tokenBody.refresh_token,
      },
      principal,
    );
  } catch {
    return authFailure(
      request,
      "service_unavailable",
      legacyTransactionCookie,
      appOrigin,
      transaction,
      "auth_session_store",
    );
  }

  const returnTo = safeReturnTo(transaction.returnTo, appOrigin);
  const notificationFlash = createAuthNotificationFlash(tokenBody.access_token);
  const destination = new URL(returnTo, appOrigin);
  destination.searchParams.set("authNotification", notificationFlash.eventId);
  const response = NextResponse.redirect(destination);
  response.cookies.set(OIDC_COOKIE_NAMES.session, sessionId, {
    httpOnly: true,
    secure: secureAuthCookie(appOrigin),
    sameSite: "lax",
    maxAge: 1800,
    path: "/",
  });
  response.cookies.delete(LEGACY_OIDC_COOKIE_NAMES.accessToken);
  response.cookies.delete(LEGACY_OIDC_COOKIE_NAMES.refreshToken);
  for (const name of [
    LEGACY_OIDC_COOKIE_NAMES.state,
    LEGACY_OIDC_COOKIE_NAMES.verifier,
    LEGACY_OIDC_COOKIE_NAMES.nonce,
    LEGACY_OIDC_COOKIE_NAMES.returnTo,
  ]) {
    response.cookies.set(name, "", {
      maxAge: 0,
      path: OIDC_CALLBACK_PATH,
    });
  }
  response.cookies.set(notificationFlash.cookieName, notificationFlash.value, {
    httpOnly: true,
    secure: secureAuthCookie(appOrigin),
    sameSite: "lax",
    maxAge: AUTH_NOTIFICATION_FLASH_TTL_SECONDS,
    path: AUTH_NOTIFICATION_FLASH_PATH,
  });
  if (legacyTransactionCookie) {
    response.cookies.set(legacyTransactionCookie, "", {
      maxAge: 0,
      path: OIDC_CALLBACK_PATH,
    });
  }
  return response;
}
