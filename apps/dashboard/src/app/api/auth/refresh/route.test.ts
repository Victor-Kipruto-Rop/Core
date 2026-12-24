// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStoreMocks = vi.hoisted(() => ({
  deleteAuthSession: vi.fn(),
  readAuthSession: vi.fn(),
  updateAuthSession: vi.fn(),
  storeOidcTransaction: vi.fn(),
}));
const refreshMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);
vi.mock("@/lib/auth/token-refresh", () => ({
  refreshStoredOidcSession: refreshMock,
}));

import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { POST } from "./route";

const sessionId = "I".repeat(43);
const storedSession = {
  accessToken: "old-access",
  refreshToken: "old-refresh",
};

function request(sessionCookie = sessionId) {
  return new NextRequest("https://dashboard.example.test/api/auth/refresh", {
    method: "POST",
    headers: {
      origin: "https://dashboard.example.test",
      cookie: `${OIDC_COOKIE_NAMES.session}=${sessionCookie}`,
    },
  });
}

beforeEach(() => {
  sessionStoreMocks.readAuthSession.mockResolvedValue(storedSession);
  sessionStoreMocks.updateAuthSession.mockResolvedValue(true);
  refreshMock.mockResolvedValue({
    status: "refreshed",
    session: {
      accessToken: "new-access",
      refreshToken: "new-refresh",
    },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("OIDC refresh", () => {
  it("does not refresh under a missing production public origin", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
    expect((await POST(request())).status).toBe(403);
    expect(sessionStoreMocks.readAuthSession).not.toHaveBeenCalled();
  });

  it("requires an opaque session cookie", async () => {
    const response = await POST(
      new NextRequest("https://dashboard.example.test/api/auth/refresh", {
        method: "POST",
        headers: { origin: "https://dashboard.example.test" },
      }),
    );

    expect(response.status).toBe(401);
    expect(sessionStoreMocks.readAuthSession).not.toHaveBeenCalled();
  });

  it("rotates tokens in Redis without exposing them in browser cookies", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(sessionStoreMocks.readAuthSession).toHaveBeenCalledWith(sessionId);
    expect(refreshMock).toHaveBeenCalledWith(sessionId, storedSession);

    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)?.value).toBe(
      sessionId,
    );
    expect(response.cookies.get("dp_access")).toBeUndefined();
    expect(response.cookies.get("dp_refresh")).toBeUndefined();
  });

  it("deletes the Redis session and clears the cookie when refresh expires", async () => {
    refreshMock.mockResolvedValue({ status: "expired" });

    const response = await POST(request());

    expect(response.status).toBe(401);
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)?.value).toBe("");
  });

  it("reports provider outages without expiring the session", async () => {
    refreshMock.mockResolvedValue({ status: "unavailable" });

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(sessionStoreMocks.deleteAuthSession).not.toHaveBeenCalled();
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)).toBeUndefined();
  });

  it("reports Redis failures explicitly", async () => {
    sessionStoreMocks.readAuthSession.mockRejectedValue(
      new Error("Redis unavailable"),
    );

    const response = await POST(request());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "AUTHENTICATION_SERVICE_UNAVAILABLE",
    });
  });

  it("rejects cross-origin refresh requests", async () => {
    const response = await POST(
      new NextRequest("https://dashboard.example.test/api/auth/refresh", {
        method: "POST",
        headers: { origin: "https://attacker.example" },
      }),
    );

    expect(response.status).toBe(403);
    expect(sessionStoreMocks.readAuthSession).not.toHaveBeenCalled();
  });
});
