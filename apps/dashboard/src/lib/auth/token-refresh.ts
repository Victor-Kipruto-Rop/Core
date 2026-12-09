import { getKeycloakServerIssuer } from "@/lib/auth/oidc";
import type { AuthSession } from "@/lib/auth/session-store";

export type TokenRefreshResult =
  | { status: "refreshed"; session: AuthSession }
  | { status: "expired" }
  | { status: "unavailable" }
  | { status: "invalid_response" };

export async function refreshOidcSession(
  session: AuthSession,
): Promise<TokenRefreshResult> {
  const issuer = getKeycloakServerIssuer();
  if (!issuer) return { status: "unavailable" };

  let response: Response;
  try {
    response = await fetch(`${issuer}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: "data-platform-dashboard",
        refresh_token: session.refreshToken,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { status: "unavailable" };
  }

  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) {
      return { status: "unavailable" };
    }
    return { status: "expired" };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { status: "invalid_response" };
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("access_token" in payload) ||
    typeof payload.access_token !== "string" ||
    payload.access_token.length === 0
  ) {
    return { status: "invalid_response" };
  }

  return {
    status: "refreshed",
    session: {
      accessToken: payload.access_token,
      refreshToken:
        "refresh_token" in payload &&
        typeof payload.refresh_token === "string" &&
        payload.refresh_token.length > 0
          ? payload.refresh_token
          : session.refreshToken,
    },
  };
}
