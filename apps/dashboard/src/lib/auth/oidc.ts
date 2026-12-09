import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const OIDC_COOKIE_NAMES = {
  accessToken: "dp_access",
  refreshToken: "dp_refresh",
} as const;

export const LEGACY_OIDC_COOKIE_NAMES = {
  state: "dp_oidc_state",
  verifier: "dp_oidc_verifier",
  nonce: "dp_oidc_nonce",
  returnTo: "dp_oidc_return",
} as const;

export const OIDC_TRANSACTION_COOKIE_PREFIX = "dp_oidc_tx_";
export const OIDC_CALLBACK_PATH = "/api/auth/callback";

export type OidcTransaction = {
  state: string;
  verifier: string;
  nonce: string;
  returnTo: string;
};

export function oidcTransactionCookieName(state: string): string | null {
  return /^[A-Za-z0-9_-]{32}$/.test(state)
    ? `${OIDC_TRANSACTION_COOKIE_PREFIX}${state}`
    : null;
}

export function getKeycloakIssuer(): string | null {
  const configuredIssuer = process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER;
  if (!configuredIssuer) return null;

  try {
    const issuer = new URL(configuredIssuer);
    const localDevelopmentIssuer =
      process.env.NEXT_PUBLIC_APP_ENV === "development" &&
      ["localhost", "127.0.0.1", "::1"].includes(issuer.hostname);
    if (
      !["http:", "https:"].includes(issuer.protocol) ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      (process.env.NODE_ENV === "production" &&
        issuer.protocol !== "https:" &&
        !localDevelopmentIssuer)
    ) {
      return null;
    }

    return issuer.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getKeycloakServerIssuer(): string | null {
  const publicIssuer = getKeycloakIssuer();
  const configuredServerIssuer = process.env.OIDC_SERVER_ISSUER;
  if (!configuredServerIssuer) return publicIssuer;
  try {
    const issuer = new URL(configuredServerIssuer);
    if (
      !["http:", "https:"].includes(issuer.protocol) ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash
    ) {
      return null;
    }
    return issuer.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getPublicAppOrigin(request: NextRequest): string | null {
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  if (!configuredOrigin) return request.nextUrl.origin;

  try {
    const origin = new URL(configuredOrigin);
    const localDevelopmentOrigin =
      process.env.NEXT_PUBLIC_APP_ENV === "development" &&
      ["localhost", "127.0.0.1", "::1"].includes(origin.hostname);
    if (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash ||
      (process.env.NODE_ENV === "production" &&
        origin.protocol !== "https:" &&
        !localDevelopmentOrigin)
    ) {
      return null;
    }

    return origin.origin;
  } catch {
    return null;
  }
}

export function safeInternalReturnPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return "/";

  try {
    const url = new URL(value, "https://core.invalid");
    if (url.origin !== "https://core.invalid") return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function safeReturnTo(value: string | null | undefined, origin: string) {
  const returnPath = safeInternalReturnPath(value);
  const url = new URL(returnPath, origin);
  return url.origin === origin
    ? `${url.pathname}${url.search}${url.hash}`
    : "/";
}

export function createOidcAuthorizationRedirect(
  request: NextRequest,
  endpoint: "auth" | "registrations",
) {
  const issuer = getKeycloakIssuer();
  const appOrigin = getPublicAppOrigin(request);
  if (!issuer || !appOrigin) {
    console.error(
      "OIDC authorization could not start: issuer or public app origin is invalid",
    );
    return NextResponse.redirect(
      new URL("/auth/error?reason=configuration_error", request.url),
    );
  }

  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const returnTo = safeReturnTo(
    request.nextUrl.searchParams.get("returnTo"),
    appOrigin,
  );
  const redirectUri = `${appOrigin}${OIDC_CALLBACK_PATH}`;
  const authorizationParameters = new URLSearchParams({
    client_id: "data-platform-dashboard",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid profile email",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  if (
    endpoint === "auth" &&
    request.nextUrl.searchParams.get("prompt") === "login"
  ) {
    authorizationParameters.set("prompt", "login");
  }

  const response = NextResponse.redirect(
    `${issuer}/protocol/openid-connect/${endpoint}?${authorizationParameters}`,
  );
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: 600,
    path: OIDC_CALLBACK_PATH,
  };
  const cookieName = oidcTransactionCookieName(state);
  if (!cookieName) {
    console.error(
      "OIDC authorization could not start: generated state is invalid",
    );
    return NextResponse.redirect(
      new URL("/auth/error?reason=configuration_error", request.url),
    );
  }

  response.cookies.set(
    cookieName,
    JSON.stringify({
      state,
      verifier,
      nonce,
      returnTo,
    } satisfies OidcTransaction),
    cookieOptions,
  );
  return response;
}
