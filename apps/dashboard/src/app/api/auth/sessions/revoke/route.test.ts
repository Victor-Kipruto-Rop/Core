// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStore = vi.hoisted(() => ({
  revokeOtherAuthSession: vi.fn(),
}));
vi.mock("@/lib/auth/session-store", () => sessionStore);

import { POST } from "./route";

const cookieSessionId = "I".repeat(43);
const targetSessionId = "a".repeat(64);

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
  sessionStore.revokeOtherAuthSession.mockResolvedValue("revoked");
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
    expect(sessionStore.revokeOtherAuthSession).toHaveBeenCalledWith(
      cookieSessionId,
      targetSessionId,
    );
    expect(result).toEqual({ revoked: true, scope: "core_dashboard" });
    expect(JSON.stringify(result)).not.toContain("access");
  });

  it("requires the current session to use ordinary logout", async () => {
    sessionStore.revokeOtherAuthSession.mockResolvedValue("current");
    const response = await POST(request({ session_id: "c".repeat(64) }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "USE_CURRENT_SIGN_OUT" });
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("rejects cross-origin and malformed session revocation requests", async () => {
    const crossOrigin = await POST(
      request({ session_id: targetSessionId }, "https://attacker.example"),
    );
    const malformed = await POST(request({ session_id: "not-an-id" }));

    expect(crossOrigin.status).toBe(403);
    expect(malformed.status).toBe(400);
    expect(sessionStore.revokeOtherAuthSession).not.toHaveBeenCalled();
  });
});
