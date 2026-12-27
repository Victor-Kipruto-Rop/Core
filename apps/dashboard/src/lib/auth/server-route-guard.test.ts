// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(url);
  }),
  readAuthSession: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./session-store", () => ({ readAuthSession: mocks.readAuthSession }));

import { getServerEnvironment } from "./server-environment";
import { requireDashboardSession } from "./server-route-guard";

describe("server-only authentication boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("APP_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "development");
    vi.stubEnv("NODE_ENV", "production");
    mocks.cookies.mockResolvedValue({ get: () => undefined });
    mocks.readAuthSession.mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("ignores public development labels and denies a missing cookie in production", async () => {
    expect(getServerEnvironment()).toBe("production");
    await expect(requireDashboardSession("/w/test/overview")).rejects.toThrow(
      "reason=expired_session",
    );
    expect(mocks.readAuthSession).not.toHaveBeenCalled();
  });

  it("requires a live server session, not just a cookie", async () => {
    mocks.cookies.mockResolvedValue({
      get: () => ({ value: "local-fixture" }),
    });
    await expect(requireDashboardSession("/onboarding")).rejects.toThrow(
      "reason=expired_session",
    );
    mocks.readAuthSession.mockResolvedValue({
      accessToken: "synthetic",
      refreshToken: "synthetic",
    });
    await expect(
      requireDashboardSession("/onboarding"),
    ).resolves.toBeUndefined();
    expect(mocks.readAuthSession).toHaveBeenCalledWith("local-fixture");
  });

  it("does not let a Redis read failure through", async () => {
    mocks.cookies.mockResolvedValue({
      get: () => ({ value: "local-fixture" }),
    });
    mocks.readAuthSession.mockRejectedValueOnce(
      new Error("fixture unavailable"),
    );
    await expect(
      requireDashboardSession("/platform/monitoring"),
    ).rejects.toThrow("reason=service_unavailable");
  });

  it("rejects an invalid server label without reading a session", async () => {
    vi.stubEnv("APP_ENV", "typo");
    await expect(requireDashboardSession("/onboarding")).rejects.toThrow(
      "reason=configuration_error",
    );
    expect(mocks.cookies).not.toHaveBeenCalled();
  });

  it("still permits explicitly configured local development", async () => {
    vi.stubEnv("APP_ENV", "development");
    await requireDashboardSession("/onboarding");
    expect(mocks.cookies).not.toHaveBeenCalled();
  });
});
