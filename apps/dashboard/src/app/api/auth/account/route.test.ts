// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStoreMocks = vi.hoisted(() => ({
  deleteAuthSession: vi.fn(),
  readAuthSession: vi.fn(),
  revokeAllAuthSessions: vi.fn(),
}));

vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);

import { POST } from "./route";

const sessionId = "I".repeat(43);

function request(
  body: unknown = { confirmation: "DELETE" },
  origin = "https://dashboard.example.test",
) {
  return new NextRequest("https://dashboard.example.test/api/auth/account", {
    method: "POST",
    headers: {
      origin,
      cookie: `dp_session=${sessionId}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  sessionStoreMocks.readAuthSession.mockResolvedValue({
    accessToken: "server-access",
    refreshToken: "server-refresh",
    subject: "keycloak-user-1",
  });
  sessionStoreMocks.deleteAuthSession.mockResolvedValue(undefined);
  sessionStoreMocks.revokeAllAuthSessions.mockResolvedValue(undefined);
  vi.stubEnv("API_BASE_URL", "https://api.example.test");
  vi.stubEnv(
    "NEXT_PUBLIC_KEYCLOAK_ISSUER",
    "https://identity.example.test/realms/data-platform",
  );
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("account deletion", () => {
  it("deletes the API account, revokes the browser session, and returns provider logout", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 204 }));

    const response = await POST(request());
    const result = await response.json();
    const logoutUrl = new URL(result.data.logout_url);

    expect(fetch).toHaveBeenCalledWith(
      new URL("https://api.example.test/api/v1/auth/account"),
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({
          Authorization: "Bearer server-access",
        }),
        body: JSON.stringify({ confirmation: "DELETE" }),
      }),
    );
    expect(sessionStoreMocks.deleteAuthSession).toHaveBeenCalledWith(sessionId);
    expect(sessionStoreMocks.revokeAllAuthSessions).toHaveBeenCalledWith(
      "keycloak-user-1",
    );
    expect(response.cookies.get("dp_session")?.value).toBe("");
    expect(logoutUrl.searchParams.get("post_logout_redirect_uri")).toBe(
      "https://dashboard.example.test",
    );
  });

  it("rejects cross-origin and unconfirmed deletion requests", async () => {
    const crossOrigin = await POST(
      request({ confirmation: "DELETE" }, "https://attacker.example"),
    );
    const invalidConfirmation = await POST(request({ confirmation: "delete" }));

    expect(crossOrigin.status).toBe(403);
    expect(invalidConfirmation.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(sessionStoreMocks.deleteAuthSession).not.toHaveBeenCalled();
  });

  it("preserves the session when workspace ownership must be transferred", async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        { error: { code: "ACCOUNT_OWNS_WORKSPACE" } },
        { status: 409 },
      ),
    );

    const response = await POST(request());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "ACCOUNT_OWNS_WORKSPACE",
    });
    expect(sessionStoreMocks.deleteAuthSession).not.toHaveBeenCalled();
  });
});
