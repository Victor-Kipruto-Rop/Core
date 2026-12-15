// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  readAuthSession: vi.fn(),
  revokeAllAuthSessions: vi.fn(),
}));
vi.mock("@/lib/auth/session-store", () => store);

import { POST } from "./route";

const sessionId = "I".repeat(43);
function request(origin = "https://dashboard.example.test") {
  return new NextRequest(
    "https://dashboard.example.test/api/auth/sessions/revoke-all",
    {
      method: "POST",
      headers: { origin, cookie: `dp_session=${sessionId}` },
    },
  );
}

beforeEach(() => {
  store.readAuthSession.mockResolvedValue({
    accessToken: "access",
    refreshToken: "refresh",
    subject: "keycloak-user-1",
  });
  store.revokeAllAuthSessions.mockResolvedValue(undefined);
  vi.stubEnv(
    "NEXT_PUBLIC_KEYCLOAK_ISSUER",
    "https://identity.example.test/realms/data-platform",
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("revoke all Core sessions", () => {
  it("revokes the identity and clears the current cookie", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(store.revokeAllAuthSessions).toHaveBeenCalledWith("keycloak-user-1");
    expect(response.cookies.get("dp_session")?.value).toBe("");
    const result = await response.json();
    expect(result.data.logout_url).toContain("/protocol/openid-connect/logout");
  });
  it("rejects cross-origin requests without touching sessions", async () => {
    const response = await POST(request("https://attacker.example"));
    expect(response.status).toBe(403);
    expect(store.readAuthSession).not.toHaveBeenCalled();
  });
  it("requires a subject-bearing session", async () => {
    store.readAuthSession.mockResolvedValue({
      accessToken: "old",
      refreshToken: "old",
    });
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(store.revokeAllAuthSessions).not.toHaveBeenCalled();
  });
});
