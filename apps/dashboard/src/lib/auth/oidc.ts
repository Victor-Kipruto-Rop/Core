import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { storeOidcTransaction } from "./session-store";
import { getServerEnvironment } from "./server-environment";

export const OIDC_COOKIE_NAMES = {
  session: "dp_session",
} as const;

export const LEGACY_OIDC_COOKIE_NAMES = {
  accessToken: "dp_access",
  refreshToken: "dp_refresh",
  state: "dp_oidc_state",
  verifier: "dp_oidc_verifier",
  nonce: "dp_oidc_nonce",
  returnTo: "dp_oidc_return",
} as const;

export const OIDC_CALLBACK_PATH = "/api/auth/callback";

function localHttpAllowed(url: URL): boolean {
  const environment = getServerEnvironment();
  return (
    (environment === "development" || environment === "testing") &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

export function secureAuthCookie(origin: string): boolean {
  const url = new URL(origin);
  return !(url.protocol === "http:" && localHttpAllowed(url));
}

export type OidcTransaction = {
  state: string;
  verifier: string;
  nonce: string;
  returnTo: string;
};

export function getKeycloakIssuer(): string | null {
  const configuredIssuer = process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER;
  if (!configuredIssuer) return null;

  try {
    const issuer = new URL(configuredIssuer);
    if (
      !["http:", "https:"].includes(issuer.protocol) ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      (issuer.protocol !== "https:" && !localHttpAllowed(issuer))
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
  try {
    const environment = getServerEnvironment();
    const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
    if (!configuredOrigin) {
      if (environment === "staging" || environment === "production")
        return null;
      const requestOrigin = new URL(request.nextUrl.origin);
      if (
        requestOrigin.protocol !== "https:" &&
        !localHttpAllowed(requestOrigin)
      )
        return null;
      return requestOrigin.origin;
    }
    const origin = new URL(configuredOrigin);
    if (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash ||
      (origin.protocol !== "https:" && !localHttpAllowed(origin))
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

export async function createOidcAuthorizationRedirect(
  request: NextRequest,
  endpoint: "auth" | "registrations",
): Promise<NextResponse> {
  const issuer = getKeycloakIssuer();
  const appOrigin = getPublicAppOrigin(request);
  if (!appOrigin) {
    return NextResponse.json(
      { error: "AUTHENTICATION_CONFIGURATION_ERROR" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!issuer) {
    console.error(
      "OIDC authorization could not start: issuer or public app origin is invalid",
    );
    return NextResponse.redirect(
      new URL("/auth/error?reason=configuration_error", appOrigin),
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
  try {
    await storeOidcTransaction(state, {
      state,
      verifier,
      nonce,
      returnTo,
    });
  } catch {
    console.error("OIDC authorization could not store its Redis transaction.");
    return NextResponse.redirect(
      new URL("/auth/error?reason=service_unavailable", appOrigin),
    );
  }
  return response;
}
