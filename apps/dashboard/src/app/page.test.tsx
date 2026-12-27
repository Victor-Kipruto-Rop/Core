import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./page";

const { mockRouter } = vi.hoisted(() => ({
  mockRouter: { replace: vi.fn(), push: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

const user = {
  id: "user-1",
  email: "analyst@example.test",
  display_name: "Analyst",
  status: "active",
  email_verified: true,
};

const workspace = {
  id: "workspace-1",
  name: "Analytics",
  slug: "analytics",
  description: null,
  status: "active",
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderHome() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Home />
    </QueryClientProvider>,
  );
}

describe("workspace entry page", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockRouter.replace.mockReset();
    mockRouter.push.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("opens a completed single workspace", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/auth/me")) {
        return jsonResponse({ data: user });
      }
      if (String(input).includes("/invitations/pending")) {
        return jsonResponse({ data: [] });
      }
      if (String(input).includes("/workspaces/workspace-1/context")) {
        return jsonResponse({
          data: { onboarding_completed: true, role: "owner", permissions: [] },
        });
      }
      return jsonResponse({ data: [workspace] });
    });

    renderHome();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking your workspace access",
    );
    expect(await screen.findByText("Opening Analytics…")).toBeInTheDocument();
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/workspaces/open/analytics",
      ),
    );
  });

  it("starts standalone setup for a verified user with no workspaces or invitations", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      jsonResponse({ data: String(input).includes("/auth/me") ? user : [] }),
    );

    renderHome();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/onboarding"),
    );
  });

  it("directs a single workspace with incomplete onboarding to the standalone flow", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/auth/me")) {
        return jsonResponse({ data: user });
      }
      if (String(input).includes("/invitations/pending")) {
        return jsonResponse({ data: [] });
      }
      if (String(input).includes("/workspaces/workspace-1/context")) {
        return jsonResponse({
          data: { onboarding_completed: false, role: "owner", permissions: [] },
        });
      }
      return jsonResponse({ data: [workspace] });
    });

    renderHome();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/workspaces/open/analytics",
      ),
    );
  });

  it("routes an unverified identity to email verification", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ data: { ...user, email_verified: false } }),
    );

    renderHome();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/auth/verify"),
    );
  });

  it("sends a verified user without a workspace to onboarding", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/auth/me")) {
        return jsonResponse({ data: user });
      }
      if (String(input).includes("/invitations/pending")) {
        return jsonResponse({ data: [] });
      }
      return jsonResponse({ data: [] });
    });

    renderHome();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/onboarding"),
    );
  });

  it("offers the Keycloak sign-in flow when the API rejects the current session", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "AUTHENTICATION_REQUIRED",
            message: "Please sign in.",
          },
        },
        401,
      ),
    );

    renderHome();
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "href",
      "/api/auth/login?returnTo=%2F",
    );
    expect(
      screen.getByRole("link", { name: "Create workspace account" }),
    ).toHaveAttribute("href", "/api/auth/register");
  });

  it("centers the session verification error without a lock icon", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("/health/ready")
        ? jsonResponse({
            status: "degraded",
            dependencies: [
              { name: "qdrant", status: "unhealthy", detail: "Unavailable" },
            ],
          })
        : jsonResponse(
            {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message:
                  "Unable to connect. Check your connection and try again.",
              },
            },
            503,
          ),
    );

    const { container } = renderHome();

    expect(
      await screen.findByRole("heading", {
        name: "We couldn’t verify your session",
      }),
    ).toBeInTheDocument();
    expect(container.querySelector(".entry-session-error")).toBeInTheDocument();
    expect(container.querySelector(".entry-icon")).not.toBeInTheDocument();
    expect(
      await screen.findByText("Platform dependencies are degraded."),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "Explore the interactive demonstration",
      }),
    ).toHaveAttribute("href", "/demo");
  });

  it("lets a user choose between multiple authorized workspaces", async () => {
    const secondWorkspace = {
      ...workspace,
      id: "workspace-2",
      name: "Research",
      slug: "research",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/auth/me")) {
        return jsonResponse({ data: user });
      }
      if (String(input).includes("/invitations/pending")) {
        return jsonResponse({ data: [] });
      }
      return jsonResponse({ data: [workspace, secondWorkspace] });
    });

    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: /research/i }));
    expect(mockRouter.push).toHaveBeenCalledWith("/workspaces/open/research");
  });

  it("reviews and accepts a pending invitation before resolving memberships", async () => {
    let accepted = false;
    const invitation = {
      id: "invitation-1",
      workspace_id: "workspace-2",
      workspace_name: "Research",
      role_name: "Analyst",
      invited_by: "Workspace owner",
      expires_at: "2026-07-01T00:00:00Z",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/me")) return jsonResponse({ data: user });
      if (url.includes("/invitations/pending")) {
        return jsonResponse({ data: accepted ? [] : [invitation] });
      }
      if (url.includes("/invitations/invitation-1/accept")) {
        accepted = true;
        return jsonResponse({
          data: {
            workspace_id: invitation.workspace_id,
            status: "accepted",
            already_accepted: false,
          },
        });
      }
      if (url.includes("/workspaces/workspace-1/context")) {
        return jsonResponse({
          data: { onboarding_completed: true, role: "owner", permissions: [] },
        });
      }
      return jsonResponse({ data: accepted ? [workspace] : [] });
    });

    renderHome();

    fireEvent.click(
      await screen.findByRole("button", { name: "Review and accept" }),
    );

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/workspaces/open/analytics",
      ),
    );
    expect(accepted).toBe(true);
  });
});
