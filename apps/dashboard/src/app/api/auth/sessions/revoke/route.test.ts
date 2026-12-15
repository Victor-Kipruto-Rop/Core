// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStore = vi.hoisted(() => ({
  readAuthSession: vi.fn(),
  revokeAuthSession: vi.fn(),
}));
vi.mock("@/lib/auth/session-store", () => sessionStore);

import { POST } from "./route";

const cookieSessionId = "I".repeat(43);
const targetSessionId = "T".repeat(24);

function request(
  payload: unknown = { session_id: targetSessionId },
  origin = "https://dashboard.example.test",
) {
  return new NextRequest(
    "https://dashboard.example.test/api/auth/sessions/revoke",
    {
      method: "POST",
      headers: {
        origin,
        cookie: `dp_session=${cookieSessionId}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
}

beforeEach(() => {
  sessionStore.readAuthSession.mockResolvedValue({
    accessToken: "access",
    refreshToken: "refresh",
    subject: "identity-123",
    recordId: "C".repeat(24),
  });
  sessionStore.revokeAuthSession.mockResolvedValue(true);
  vi.stubEnv(
    "NEXT_PUBLIC_KEYCLOAK_ISSUER",
    "https://identity.example.test/realms/data-platform",
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("selective session revocation", () => {
  it("revokes a selected session without returning credentials", async () => {
    const response = await POST(request());
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(sessionStore.revokeAuthSession).toHaveBeenCalledWith(
      "identity-123",
      targetSessionId,
    );
    expect(result.data).toEqual({ revoked: true });
    expect(JSON.stringify(result)).not.toContain("access");
  });

  it("clears the browser cookie and logs out when revoking the current session", async () => {
    const response = await POST(request({ session_id: "C".repeat(24) }));
    const result = await response.json();

    expect(response.cookies.get("dp_session")?.value).toBe("");
    expect(result.data.logout_url).toContain("/protocol/openid-connect/logout");
  });

  it("rejects cross-origin and malformed session revocation requests", async () => {
    const crossOrigin = await POST(
      request({ session_id: targetSessionId }, "https://attacker.example"),
    );
    const malformed = await POST(request({ session_id: "not-an-id" }));

    expect(crossOrigin.status).toBe(403);
    expect(malformed.status).toBe(400);
    expect(sessionStore.revokeAuthSession).not.toHaveBeenCalled();
  });
});
