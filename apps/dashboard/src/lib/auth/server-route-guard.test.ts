// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  redirect: vi.fn(),
  readAuthSession: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./session-store", () => ({
  readAuthSession: mocks.readAuthSession,
}));

import { requireDashboardSession } from "./server-route-guard";
import { getServerEnvironment } from "./server-environment";

describe("server authentication boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "production");
    mocks.cookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: "session-id" }),
    });
  });

  it("allows a protected page only when the server session exists", async () => {
    mocks.readAuthSession.mockResolvedValue({ accessToken: "token" });

    await requireDashboardSession("/w/analytics/overview");

    expect(mocks.cookies).toHaveBeenCalledOnce();
    expect(mocks.readAuthSession).toHaveBeenCalledWith("session-id");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("redirects when the browser has no session cookie", async () => {
    mocks.cookies.mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    });

    await requireDashboardSession("/w/analytics/overview");

    expect(mocks.readAuthSession).not.toHaveBeenCalled();
    expect(mocks.redirect).toHaveBeenCalledWith(
      "/auth/error?reason=expired_session&returnTo=%2Fw%2Fanalytics%2Foverview",
    );
  });

  it("redirects when Redis reports that the session is expired or revoked", async () => {
    mocks.readAuthSession.mockResolvedValue(null);

    await requireDashboardSession("/w/analytics/overview");

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/auth/error?reason=expired_session&returnTo=%2Fw%2Fanalytics%2Foverview",
    );
  });

  it("preserves the development-only local authentication bypass", async () => {
    vi.stubEnv("APP_ENV", "development");

    await requireDashboardSession("/w/analytics/overview");

    expect(mocks.cookies).not.toHaveBeenCalled();
    expect(mocks.readAuthSession).not.toHaveBeenCalled();
  });

  it("treats a production Node runtime as production when app labels are absent", () => {
    vi.stubEnv("APP_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", undefined);
    vi.stubEnv("NODE_ENV", "production");

    expect(getServerEnvironment()).toBe("production");
  });

  it("enforces the route guard when production is inferred from Node", async () => {
    vi.stubEnv("APP_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", undefined);
    vi.stubEnv("NODE_ENV", "production");
    mocks.cookies.mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    });

    await requireDashboardSession("/w/analytics/overview");

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/auth/error?reason=expired_session&returnTo=%2Fw%2Fanalytics%2Foverview",
    );
  });

  it("does not bypass the guard if Redis cannot validate the session", async () => {
    mocks.readAuthSession.mockRejectedValue(new Error("Redis unavailable"));

    await expect(
      requireDashboardSession("/w/analytics/overview"),
    ).rejects.toThrow("Redis unavailable");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
