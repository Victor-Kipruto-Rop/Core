// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStore = vi.hoisted(() => ({
  listAuthSessions: vi.fn(),
  readAuthSession: vi.fn(),
}));
vi.mock("@/lib/auth/session-store", () => sessionStore);

import { GET } from "./route";

const sessionId = "I".repeat(43);
const session = {
  accessToken: "server-access-token",
  refreshToken: "server-refresh-token",
  subject: "identity-123",
};

function request() {
  return new NextRequest("https://dashboard.example.test/api/auth/sessions", {
    headers: { cookie: `dp_session=${sessionId}` },
  });
}

beforeEach(() => {
  sessionStore.readAuthSession.mockResolvedValue(session);
  sessionStore.listAuthSessions.mockResolvedValue([
    {
      id: "A".repeat(24),
      createdAt: "2026-12-15T20:00:00.000Z",
      lastSeenAt: "2026-12-15T20:05:00.000Z",
      userAgent: "Browser",
      current: true,
    },
  ]);
});

afterEach(() => vi.clearAllMocks());

describe("authentication session inventory", () => {
  it("returns only safe session metadata and disables caching", async () => {
    const response = await GET(request());
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(sessionStore.listAuthSessions).toHaveBeenCalledWith(
      "identity-123",
      sessionId,
    );
    expect(result.data.sessions[0]).toMatchObject({
      id: "A".repeat(24),
      current: true,
      userAgent: "Browser",
    });
    expect(JSON.stringify(result)).not.toContain("server-access-token");
    expect(JSON.stringify(result)).not.toContain("server-refresh-token");
  });

  it("rejects requests without a valid authenticated session", async () => {
    sessionStore.readAuthSession.mockResolvedValue(null);

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(sessionStore.listAuthSessions).not.toHaveBeenCalled();
  });
});
