// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ list: vi.fn(), revoke: vi.fn() }));
vi.mock("@/lib/auth/session-store", () => ({
  listAuthSessions: mock.list,
  revokeOtherAuthSession: mock.revoke,
}));
import { GET } from "./route";
import { POST } from "./revoke/route";

const origin = "https://core.example.test";
const target = "a".repeat(64);
function request(post = false, source = origin, targetId = target) {
  return new NextRequest(
    origin + "/api/auth/sessions" + (post ? "/revoke" : ""),
    {
      method: post ? "POST" : "GET",
      headers: { origin: source, cookie: "dp_session=fixture-session" },
      ...(post
        ? {
            body: JSON.stringify({
              session_id: targetId,
              issuer: "foreign",
              subject: "foreign",
            }),
          }
        : {}),
    },
  );
}
describe("Dashboard session endpoints", () => {
  it("returns only store-provided summaries with no cache", async () => {
    mock.list.mockResolvedValue({
      status: "ok",
      sessions: [{ id: target, current: true, createdAt: 100, expiresAt: 200 }],
    });
    const response = await GET(request());
    expect(mock.list).toHaveBeenCalledWith("fixture-session");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      sessions: [{ id: target, current: true, createdAt: 100, expiresAt: 200 }],
    });
  });
  it("fails closed on old sessions and store outages", async () => {
    mock.list.mockResolvedValue({ status: "legacy" });
    expect((await GET(request())).status).toBe(409);
    mock.list.mockRejectedValueOnce(new Error("secret"));
    expect((await GET(request())).status).toBe(503);
  });
  it("ignores supplied identity and rejects foreign, current and missing targets", async () => {
    mock.revoke
      .mockResolvedValueOnce("not_found")
      .mockResolvedValueOnce("current")
      .mockResolvedValueOnce("missing");
    expect((await POST(request(true))).status).toBe(404);
    expect(mock.revoke).toHaveBeenCalledWith("fixture-session", target);
    expect((await POST(request(true))).status).toBe(409);
    expect((await POST(request(true))).status).toBe(401);
  });
  it("blocks cross-origin and invalid handles before using Redis", async () => {
    mock.revoke.mockClear();
    expect((await POST(request(true, "https://foreign.test"))).status).toBe(
      403,
    );
    expect((await POST(request(true, origin, "cookie-token"))).status).toBe(
      400,
    );
    expect(mock.revoke).not.toHaveBeenCalled();
  });
});
