import { getKeycloakServerIssuer } from "@/lib/auth/oidc";
import type { AuthSession } from "@/lib/auth/session-store";
import {
  acquireAuthRefreshLock,
  deleteAuthSession,
  readAuthSession,
  releaseAuthRefreshLock,
  updateAuthSession,
} from "@/lib/auth/session-store";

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
    payload.access_token.length === 0 ||
    !("refresh_token" in payload) ||
    typeof payload.refresh_token !== "string" ||
    payload.refresh_token.length === 0
  ) {
    return { status: "invalid_response" };
  }

  return {
    status: "refreshed",
    session: {
      ...session,
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
    },
  };
}

/** Rotate a provider token once across concurrent dashboard requests. */
export async function refreshStoredOidcSession(
  sessionId: string,
  observed: AuthSession,
): Promise<TokenRefreshResult> {
  try {
    const current = await readAuthSession(sessionId);
    if (!current) return { status: "expired" };
    if (current.refreshToken !== observed.refreshToken) {
      return { status: "refreshed", session: current };
    }

    const owner = await acquireAuthRefreshLock(sessionId);
    if (!owner) {
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        const updated = await readAuthSession(sessionId);
        if (!updated) return { status: "expired" };
        if (updated.refreshToken !== observed.refreshToken) {
          return { status: "refreshed", session: updated };
        }
      }
      return { status: "unavailable" };
    }

    try {
      const locked = await readAuthSession(sessionId);
      if (!locked) return { status: "expired" };
      if (locked.refreshToken !== observed.refreshToken) {
        return { status: "refreshed", session: locked };
      }
      const result = await refreshOidcSession(locked);
      if (result.status === "refreshed") {
        const saved = await updateAuthSession(sessionId, result.session);
        return saved ? result : { status: "expired" };
      }
      if (result.status === "expired") await deleteAuthSession(sessionId);
      return result;
    } finally {
      await releaseAuthRefreshLock(sessionId, owner);
    }
  } catch {
    return { status: "unavailable" };
  }
}
