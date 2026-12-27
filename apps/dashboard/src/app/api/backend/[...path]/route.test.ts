import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: vi.fn(),
}));
const sessionStoreMocks = vi.hoisted(() => ({
  deleteAuthSession: vi.fn(),
  readAuthSession: vi.fn(),
  storeOidcTransaction: vi.fn(),
  updateAuthSession: vi.fn(),
}));
const refreshMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ cookies: mockCookies }));
vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);
vi.mock("@/lib/auth/token-refresh", () => ({
  refreshStoredOidcSession: refreshMock,
}));

import { GET, POST, PUT } from "./route";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://core.example.test");
});

it("does not use a public development label to skip production API authentication", async () => {
  vi.stubEnv("APP_ENV", undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "development");
  vi.stubEnv("NODE_ENV", "production");
  mockCookies.mockResolvedValue({ get: () => undefined });
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const response = await GET(
    new NextRequest("https://core.example.test/api/backend/workspaces"),
    {
      params: Promise.resolve({ path: ["workspaces"] }),
    },
  );
  expect(response.status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("fails closed on state-changing requests if the production origin is missing", async () => {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const response = await POST(
    new NextRequest("https://untrusted.example.test/api/backend/workspaces", {
      method: "POST",
      headers: { origin: "https://untrusted.example.test" },
    }),
    { params: Promise.resolve({ path: ["workspaces"] }) },
  );
  expect(response.status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function request(path: string[]) {
  return new NextRequest(
    "https://core.example.test/api/backend/" + path.join("/"),
    {
      method: "POST",
      headers: {
        origin: "https://core.example.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({ token: "invite-token" }),
    },
  );
}

describe("backend invitation proxy", () => {
  beforeEach(() => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue(null);
    mockCookies.mockResolvedValue({ get: vi.fn(() => undefined) });
  });

  it("allows only token preview without a dashboard session", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { status: "pending" }, meta: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request(["invitations", "preview"]), {
      params: Promise.resolve({ path: ["invitations", "preview"] }),
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "http://api.example.test/api/v1/invitations/preview",
    );
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has("Authorization"),
    ).toBe(false);
  });

  it("still requires a dashboard session for invitation acceptance", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request(["invitations", "accept"]), {
      params: Promise.resolve({ path: ["invitations", "accept"] }),
    });

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects state-changing requests from a foreign origin", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const foreignRequest = new NextRequest(
      "https://core.example.test/api/backend/invitations/accept",
      {
        method: "POST",
        headers: {
          origin: "https://attacker.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ token: "invite-token" }),
      },
    );

    const response = await POST(foreignRequest, {
      params: Promise.resolve({ path: ["invitations", "accept"] }),
    });

    expect(response.status).toBe(403);
  });

  it("accepts the configured public origin behind a container host", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://dashboard.public.test");
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ data: { id: "workspace-1" }, meta: {} }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const request = new NextRequest(
      "http://dashboard-container:3000/api/backend/workspaces",
      {
        method: "POST",
        headers: {
          origin: "https://dashboard.public.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Test workspace",
          slug: "test-workspace",
        }),
      },
    );

    const response = await POST(request, {
      params: Promise.resolve({ path: ["workspaces"] }),
    });

    expect(response.status).toBe(201);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "http://api.example.test/api/v1/workspaces",
    );
  });

  it("forwards workspace onboarding preference updates", async () => {
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ data: { preferences_completed: true }, meta: {} }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const updateRequest = new NextRequest(
      "https://core.example.test/api/backend/workspaces/workspace-1/onboarding/preferences",
      {
        method: "PUT",
        headers: {
          origin: "https://core.example.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ default_sync_mode: "full_refresh" }),
      },
    );

    const response = await PUT(updateRequest, {
      params: Promise.resolve({
        path: ["workspaces", "workspace-1", "onboarding", "preferences"],
      }),
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PUT");
    await expect(
      new Response(fetchMock.mock.calls[0]?.[1]?.body).json(),
    ).resolves.toEqual({ default_sync_mode: "full_refresh" });
  });

  it("preserves an upstream 403 error instead of replacing it with a generic message", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://dashboard.public.test");
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "EMAIL_VERIFICATION_REQUIRED",
              message: "Email verification is required.",
              details: [],
            },
            meta: { request_id: "test-request" },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const request = new NextRequest(
      "http://dashboard-container:3000/api/backend/workspaces",
      {
        method: "POST",
        headers: {
          origin: "https://dashboard.public.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Test", slug: "test" }),
      },
    );

    const response = await POST(request, {
      params: Promise.resolve({ path: ["workspaces"] }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: "EMAIL_VERIFICATION_REQUIRED",
        message: "Email verification is required.",
      },
    });
  });

  it("refreshes tokens in Redis after an upstream 401 without exposing them", async () => {
    const sessionId = "I".repeat(43);
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "expired-access",
      refreshToken: "old-refresh",
    });
    sessionStoreMocks.updateAuthSession.mockResolvedValue(true);
    refreshMock.mockResolvedValue({
      status: "refreshed",
      session: {
        accessToken: "new-access",
        refreshToken: "new-refresh",
      },
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: sessionId } : undefined,
      ),
    });
    const authorizations: Array<string | null> = [];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        authorizations.push(new Headers(init?.headers).get("authorization"));
        return authorizations.length === 1
          ? new Response(JSON.stringify({ detail: "expired" }), {
              status: 401,
              headers: { "content-type": "application/json" },
            })
          : new Response(JSON.stringify({ data: [], meta: {} }), {
              status: 200,
              headers: { "content-type": "application/json" },
            });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      new NextRequest("https://dashboard.example.test/api/backend/workspaces"),
      { params: Promise.resolve({ path: ["workspaces"] }) },
    );

    expect(response.status).toBe(200);

    expect(authorizations).toEqual([
      "Bearer expired-access",
      "Bearer new-access",
    ]);
    expect(response.cookies.get("dp_session")?.value).toBe(sessionId);
    expect(response.cookies.get("dp_access")).toBeUndefined();
    expect(response.cookies.get("dp_refresh")).toBeUndefined();
  });

  it("reports Redis session read failures instead of treating them as signed out", async () => {
    sessionStoreMocks.readAuthSession.mockRejectedValue(
      new Error("Redis unavailable"),
    );
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });

    const response = await GET(
      new NextRequest("https://dashboard.example.test/api/backend/workspaces"),
      { params: Promise.resolve({ path: ["workspaces"] }) },
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTHENTICATION_STORE_UNAVAILABLE" },
    });
  });

  it("expires an opaque cookie when its Redis session is no longer present", async () => {
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });

    const response = await GET(
      new NextRequest("https://dashboard.example.test/api/backend/workspaces"),
      { params: Promise.resolve({ path: ["workspaces"] }) },
    );

    expect(response.status).toBe(401);
    expect(response.cookies.get("dp_session")?.value).toBe("");
  });
});

describe("RAG answer proxy timeout", () => {
  it("allows a bounded local-provider answer call to complete", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: "completed" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const path = [
      "workspaces",
      "workspace-id",
      "rag",
      "conversations",
      "conversation-id",
      "turns",
    ];

    const response = await POST(request(path), {
      params: Promise.resolve({ path }),
    });

    expect(response.status).toBe(200);
    expect(timeoutSpy).toHaveBeenCalledWith(175_000);
  });

  it("preserves the authenticated streaming answer response", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('event: delta\ndata: {"text":"Hello"}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const path = [
      "workspaces",
      "workspace-id",
      "rag",
      "conversations",
      "conversation-id",
      "turns",
      "stream",
    ];

    const response = await POST(request(path), {
      params: Promise.resolve({ path }),
    });

    expect(response.status).toBe(200);
    expect(timeoutSpy).toHaveBeenCalledWith(175_000);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-cache");
    await expect(response.text()).resolves.toContain('"text":"Hello"');
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer test-token");
  });
});

describe("private storage stream proxy", () => {
  it("forwards only an authenticated storage stream and its attachment header", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: {
          "content-type": "application/octet-stream",
          "content-disposition": "attachment; filename*=UTF-8''file.bin",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const path = [
      "workspaces",
      "workspace-id",
      "storage",
      "objects",
      "object-id",
      "stream",
    ];
    const response = await GET(
      new NextRequest(
        `https://core.example.test/api/backend/${path.join("/")}`,
      ),
      { params: Promise.resolve({ path }) },
    );

    expect(response.status).toBe(200);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([
      1, 2, 3,
    ]);
    expect(response.headers.get("content-disposition")).toContain("file.bin");
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer test-token");
  });
});

describe("authenticated notification stream proxy", () => {
  it("preserves the server-sent event response from the authenticated API", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-token",
      refreshToken: "refresh-token",
    });
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_session" ? { value: "I".repeat(43) } : undefined,
      ),
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("event: refresh\ndata: {}\n\n", {
        headers: { "content-type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const path = ["workspaces", "workspace-id", "notifications", "stream"];

    const response = await GET(
      new NextRequest(
        `https://core.example.test/api/backend/${path.join("/")}`,
      ),
      { params: Promise.resolve({ path }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-cache");
    expect(await response.text()).toBe("event: refresh\ndata: {}\n\n");
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer test-token");
  });
});

describe("platform monitoring proxy", () => {
  beforeEach(() => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
  });

  function proxyGet(parts: string[], query = "") {
    return GET(
      new NextRequest(
        `https://core.example.test/api/backend/${parts.join("/")}${query}`,
      ),
      {
        params: Promise.resolve({ path: parts }),
      },
    );
  }

  function withSession() {
    mockCookies.mockResolvedValue({
      get: vi.fn(() => ({ value: "A".repeat(43) })),
    });
    sessionStoreMocks.readAuthSession.mockResolvedValue({
      accessToken: "test-session-token",
    });
  }

  it("forwards the exact platform telemetry path and preserves upstream authorization", async () => {
    withSession();
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "ACCESS_DENIED", message: "Denied" },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await proxyGet(
      ["monitoring", "platform", "slo"],
      "?period=24h",
    );
    expect(response.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "http://api.example.test/api/v1/monitoring/platform/slo?period=24h",
    );
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer test-session-token");
  });

  it("requires a production session and rejects undefined monitoring routes", async () => {
    mockCookies.mockResolvedValue({ get: vi.fn(() => undefined) });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(
      (await proxyGet(["monitoring", "platform", "infrastructure"])).status,
    ).toBe(401);
    expect(
      (await proxyGet(["monitoring", "platform", "not-a-dashboard-route"]))
        .status,
    ).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not forward platform monitoring mutations from a different origin", async () => {
    withSession();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const path = ["monitoring", "platform", "alerts", "fixture", "silence"];
    const request = new NextRequest(
      "https://core.example.test/api/backend/" + path.join("/"),
      {
        method: "POST",
        headers: { origin: "https://unrelated.example" },
      },
    );
    expect(
      (await POST(request, { params: Promise.resolve({ path }) })).status,
    ).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
