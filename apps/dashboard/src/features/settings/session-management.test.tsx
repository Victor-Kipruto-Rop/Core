import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionManagement } from "./session-management";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const current = {
  id: "a".repeat(64),
  current: true,
  createdAt: 100,
  expiresAt: 200,
};
const other = {
  id: "b".repeat(64),
  current: false,
  createdAt: 100,
  expiresAt: 200,
};
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

describe("Dashboard sessions settings", () => {
  it("requires confirmation, sends only the selected handle, and reloads after success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ sessions: [current, other] }))
      .mockResolvedValueOnce(response({ revoked: true }))
      .mockResolvedValueOnce(response({ sessions: [current] }));
    vi.stubGlobal("fetch", fetchMock);
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    render(<SessionManagement />);
    const button = await screen.findByRole("button", {
      name: "Sign out session",
    });
    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    await screen.findByText("Other Core dashboard session signed out.");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Sign out session" }),
      ).not.toBeInTheDocument(),
    );
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/sessions/revoke",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ session_id: other.id }),
      }),
    );
    expect(screen.getByText("Current session")).toBeInTheDocument();
  });
  it("does not fabricate a session inventory for older sign-ins", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({}, 409)));
    render(<SessionManagement />);
    expect(
      await screen.findByText(
        "Sign out and sign in again to enable session inventory.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign out session" }),
    ).not.toBeInTheDocument();
  });
});
