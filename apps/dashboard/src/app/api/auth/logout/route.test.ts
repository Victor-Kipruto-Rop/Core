import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const sessionStoreMocks = vi.hoisted(() => ({
  deleteAuthSession: vi.fn(),
  readAuthSession: vi.fn(),
  storeOidcTransaction: vi.fn(),
}));

vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);

import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  AUTH_NOTIFICATION_FLASH_PATH,
  createAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";
import { POST } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

beforeEach(() => {
  sessionStoreMocks.readAuthSession.mockResolvedValue(null);
  sessionStoreMocks.deleteAuthSession.mockResolvedValue(undefined);
});

describe("OIDC logout", () => {
  it("uses the configured public origin for Keycloak logout return", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

    const response = await POST(
      new NextRequest("http://dashboard-container:3000/api/auth/logout", {
        method: "POST",
      }),
    );
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.searchParams.get("post_logout_redirect_uri")).toBe(
      "http://localhost:3000",
    );
  });

  it("clears session and in-progress authorization cookies", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const flash = createAuthNotificationFlash("validated-access-token");

    const response = await POST(
      new NextRequest("http://localhost:3001/api/auth/logout", {
        method: "POST",
        headers: {
          cookie: `${flash.cookieName}=${encodeURIComponent(flash.value)}`,
        },
      }),
    );

    expect(response.headers.get("location")).toContain(
      "/protocol/openid-connect/logout",
    );
    for (const name of [
      "dp_access",
      "dp_refresh",
      "dp_oidc_state",
      "dp_oidc_verifier",
      "dp_oidc_nonce",
      "dp_oidc_return",
    ]) {
      expect(response.cookies.get(name)?.value ?? "").toBe("");
    }
    expect(
      response.cookies
        .getAll()
        .some((cookie) =>
          cookie.name.startsWith(AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX),
        ),
    ).toBe(true);
    expect(response.cookies.get(flash.cookieName)?.value).toBe("");
    expect(response.cookies.get(flash.cookieName)?.path).toBe(
      AUTH_NOTIFICATION_FLASH_PATH,
    );
  });

  it("deletes the server-side session before redirecting to the identity provider", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "https://identity.example.test/realms/data-platform",
    );
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "access",
      refreshToken: "refresh",
    });
    const sessionId = "I".repeat(43);
    const response = await POST(
      new NextRequest("https://dashboard.example.test/api/auth/logout", {
        method: "POST",
        headers: { cookie: `dp_session=${sessionId}` },
      }),
    );
    const location = new URL(response.headers.get("location") ?? "");

    expect(sessionStoreMocks.deleteAuthSession).toHaveBeenCalledWith(sessionId);
    expect(location.searchParams.get("post_logout_redirect_uri")).toBe(
      "https://dashboard.example.test",
    );
    expect(response.cookies.get("dp_session")?.value).toBe("");
  });
});
