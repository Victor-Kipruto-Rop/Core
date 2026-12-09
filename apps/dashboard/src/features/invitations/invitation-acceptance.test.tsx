import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { InvitationAcceptance } from "./invitation-acceptance";

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    invitationPreview: vi.fn(),
    me: vi.fn(),
    acceptInvitation: vi.fn(),
  },
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

const token = "a".repeat(43);
const preview = {
  status: "pending" as const,
  email: "member@example.test",
  workspace_name: "Analytics",
  role_name: "Analyst",
  invited_by: "Workspace owner",
  expires_at: "2026-07-01T00:00:00Z",
};
const profile = {
  id: "user-1",
  email: "member@example.test",
  display_name: "Member",
  status: "active",
  email_verified: true,
};

describe("workspace invitation acceptance", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(
      window.history.state,
      "",
      `/invitations/accept?token=${token}`,
    );
    mockApi.invitationPreview.mockResolvedValue({ data: preview });
    mockApi.me.mockResolvedValue(profile);
    mockApi.acceptInvitation.mockResolvedValue({
      data: {
        workspace_id: "workspace-1",
        status: "accepted",
        already_accepted: false,
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("accepts a pending invitation through the API and confirms success", async () => {
    render(<InvitationAcceptance />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Accept invitation" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Invitation accepted" }),
    ).toBeInTheDocument();
    expect(mockApi.acceptInvitation).toHaveBeenCalledWith(token);
    expect(window.location.search).toBe("");
  });

  it("preserves the invite through Keycloak sign-in when no dashboard session exists", async () => {
    mockApi.me.mockRejectedValue(
      new ApiError("Sign in.", 401, "AUTH_REQUIRED", null),
    );

    render(<InvitationAcceptance />);

    const signIn = await screen.findByRole("link", { name: "Sign in" });
    const signInUrl = new URL(
      signIn.getAttribute("href") ?? "",
      window.location.origin,
    );
    const returnTo = signInUrl.searchParams.get("returnTo");

    expect(returnTo).toBe(`/invitations/accept?token=${token}`);
    expect(
      screen.getByRole("link", {
        name: "Create an account with the invited email",
      }),
    ).toHaveAttribute("href", expect.stringContaining("/api/auth/register?"));
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("requires a fresh Keycloak login when the current identity differs", async () => {
    mockApi.me.mockResolvedValue({
      ...profile,
      email: "another@example.test",
    });

    render(<InvitationAcceptance />);

    const switchAccount = await screen.findByRole("link", {
      name: /switch account/i,
    });
    const loginUrl = new URL(
      switchAccount.getAttribute("href") ?? "",
      window.location.origin,
    );

    expect(loginUrl.searchParams.get("prompt")).toBe("login");
    expect(loginUrl.searchParams.get("returnTo")).toContain(token);
  });

  it("sends an unverified invited account back through Keycloak", async () => {
    mockApi.me.mockResolvedValue({ ...profile, email_verified: false });

    render(<InvitationAcceptance />);

    const verifyEmail = await screen.findByRole("link", {
      name: /continue to email verification/i,
    });
    const loginUrl = new URL(
      verifyEmail.getAttribute("href") ?? "",
      window.location.origin,
    );

    expect(loginUrl.searchParams.get("prompt")).toBe("login");
    expect(loginUrl.searchParams.get("returnTo")).toContain(token);
  });
});
