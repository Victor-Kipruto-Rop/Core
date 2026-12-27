import { getKeycloakServerIssuer } from "@/lib/auth/oidc";
import {
  acquireAuthRefreshLock,
  finishAuthRefresh,
  readAuthSession,
  releaseAuthRefreshLock,
  type AuthSession,
} from "@/lib/auth/session-store";

export type TokenRefreshResult =
  | { status: "refreshed"; session: AuthSession }
  | { status: "expired" }
  | { status: "unavailable" }
  | { status: "invalid_response" };

async function refreshOidcSession(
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
    if (response.status === 400) {
      const payload: unknown = await response.json().catch(() => null);
      if (
        typeof payload === "object" &&
        payload !== null &&
        "error" in payload &&
        payload.error === "invalid_grant"
      ) {
        return { status: "expired" };
      }
    }
    // A provider configuration error or ambiguous response is not evidence of logout.
    return { status: "unavailable" };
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

function changed(current: AuthSession, observed: AuthSession): boolean {
  return (
    current.accessToken !== observed.accessToken ||
    current.refreshToken !== observed.refreshToken
  );
}

/** Both refresh entry points share this server-side serialization path. */
export async function refreshStoredOidcSession(
  sessionId: string,
  observed: AuthSession,
): Promise<TokenRefreshResult> {
  try {
    const current = await readAuthSession(sessionId);
    if (!current) return { status: "expired" };
    if (changed(current, observed))
      return { status: "refreshed", session: current };

    const owner = await acquireAuthRefreshLock(sessionId);
    if (!owner) {
      // A waiting request never calls the provider with the same stale token.
      for (let attempt = 0; attempt < 80; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        const latest = await readAuthSession(sessionId);
        if (!latest) return { status: "expired" };
        if (changed(latest, observed))
          return { status: "refreshed", session: latest };
      }
      return { status: "unavailable" };
    }
    try {
      const locked = await readAuthSession(sessionId);
      if (!locked) return { status: "expired" };
      if (changed(locked, observed))
        return { status: "refreshed", session: locked };
      const result = await refreshOidcSession(locked);
      if (result.status === "refreshed" || result.status === "expired") {
        const committed = await finishAuthRefresh(
          sessionId,
          owner,
          result.status === "refreshed" ? result.session : null,
        );
        if (committed === "missing") return { status: "expired" };
        if (committed === "lost") return { status: "unavailable" };
      }
      return result;
    } finally {
      // The lease also expires. A release error must not undo an already committed refresh.
      await releaseAuthRefreshLock(sessionId, owner).catch(() => undefined);
    }
  } catch {
    return { status: "unavailable" };
  }
}
