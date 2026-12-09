import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mockCookies }));

import { GET, POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function request(path: string[]) {
  return new NextRequest(
    "http://localhost:3001/api/backend/" + path.join("/"),
    {
      method: "POST",
      headers: {
        origin: "http://localhost:3001",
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
      "http://localhost:3001/api/backend/invitations/accept",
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
});

describe("private storage stream proxy", () => {
  it("forwards only an authenticated storage stream and its attachment header", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("API_BASE_URL", "http://api.example.test");
    mockCookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "dp_access" ? { value: "test-token" } : undefined,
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
      new NextRequest(`http://localhost:3001/api/backend/${path.join("/")}`),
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
