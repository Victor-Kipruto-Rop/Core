// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

const issuerMock = vi.hoisted(() => vi.fn());
const storeMock = vi.hoisted(() => ({
  acquireAuthRefreshLock: vi.fn(),
  deleteAuthSession: vi.fn(),
  readAuthSession: vi.fn(),
  releaseAuthRefreshLock: vi.fn(),
  updateAuthSession: vi.fn(),
}));

vi.mock("./oidc", () => ({
  getKeycloakServerIssuer: issuerMock,
}));
vi.mock("./session-store", () => storeMock);

import { refreshOidcSession, refreshStoredOidcSession } from "./token-refresh";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("stored OIDC refresh", () => {
  it("rotates a token once when two requests refresh the same session", async () => {
    issuerMock.mockReturnValue("https://identity.example.test/realms/core");
    const oldSession = {
      accessToken: "old-access",
      refreshToken: "old-refresh",
    };
    const newSession = {
      accessToken: "new-access",
      refreshToken: "new-refresh",
    };
    let stored = oldSession;
    let locked = false;
    let finishProvider: ((response: Response) => void) | undefined;
    const provider = new Promise<Response>((resolve) => {
      finishProvider = resolve;
    });
    const fetchMock = vi.fn().mockReturnValue(provider);
    vi.stubGlobal("fetch", fetchMock);
    storeMock.readAuthSession.mockImplementation(async () => stored);
    storeMock.acquireAuthRefreshLock.mockImplementation(async () => {
      if (locked) return null;
      locked = true;
      return "lock-owner";
    });
    storeMock.updateAuthSession.mockImplementation(async (_id, value) => {
      stored = value;
      return true;
    });
    storeMock.releaseAuthRefreshLock.mockResolvedValue(undefined);

    const first = refreshStoredOidcSession("session-id", oldSession);
    const second = refreshStoredOidcSession("session-id", oldSession);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    finishProvider?.(
      Response.json({
        access_token: "new-access",
        refresh_token: "new-refresh",
      }),
    );

    await expect(first).resolves.toEqual({
      status: "refreshed",
      session: newSession,
    });
    await expect(second).resolves.toEqual({
      status: "refreshed",
      session: newSession,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storeMock.updateAuthSession).toHaveBeenCalledTimes(1);
  });

  it("preserves the stored session when the provider is unavailable", async () => {
    const session = { accessToken: "old-access", refreshToken: "old-refresh" };
    storeMock.readAuthSession.mockResolvedValue(session);
    storeMock.acquireAuthRefreshLock.mockResolvedValue("lock-owner");
    storeMock.releaseAuthRefreshLock.mockResolvedValue(undefined);
    issuerMock.mockReturnValue(null);

    await expect(
      refreshStoredOidcSession("session-id", session),
    ).resolves.toEqual({ status: "unavailable" });
    expect(storeMock.updateAuthSession).not.toHaveBeenCalled();
    expect(storeMock.deleteAuthSession).not.toHaveBeenCalled();
    expect(storeMock.releaseAuthRefreshLock).toHaveBeenCalledWith(
      "session-id",
      "lock-owner",
    );
  });
});

describe("OIDC refresh-token rotation", () => {
  it("stores the replacement refresh token returned by the identity provider", async () => {
    issuerMock.mockReturnValue("https://identity.example.test/realms/core");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          access_token: "new-access",
          refresh_token: "new-refresh",
        }),
      ),
    );

    await expect(
      refreshOidcSession({
        accessToken: "old-access",
        refreshToken: "old-refresh",
      }),
    ).resolves.toEqual({
      status: "refreshed",
      session: {
        accessToken: "new-access",
        refreshToken: "new-refresh",
      },
    });
  });

  it("rejects a successful response without a rotated refresh token", async () => {
    issuerMock.mockReturnValue("https://identity.example.test/realms/core");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ access_token: "new-access" })),
    );

    await expect(
      refreshOidcSession({
        accessToken: "old-access",
        refreshToken: "old-refresh",
      }),
    ).resolves.toEqual({ status: "invalid_response" });
  });
});
