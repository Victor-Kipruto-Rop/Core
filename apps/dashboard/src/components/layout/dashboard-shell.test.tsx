import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardShell } from "./dashboard-shell";

const { mockApi, mockRouter, mockLocation } = vi.hoisted(() => ({
  mockApi: {
    workspaces: vi.fn(),
    me: vi.fn(),
    workspaceContext: vi.fn(),
  },
  mockRouter: { replace: vi.fn(), push: vi.fn() },
  mockLocation: { pathname: "/w/analytics/overview", search: "" },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockLocation.pathname,
  useSearchParams: () => new URLSearchParams(mockLocation.search),
  useRouter: () => mockRouter,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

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

function renderShell() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <DashboardShell workspaceSlug="analytics">
        <p>Workspace route</p>
      </DashboardShell>
    </QueryClientProvider>,
  );
}

describe("workspace onboarding route gate", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockLocation.pathname = "/w/analytics/overview";
    mockLocation.search = "";
    mockApi.workspaces.mockResolvedValue({ data: [workspace] });
    mockApi.me.mockResolvedValue({
      id: "user-1",
      email: "member@example.test",
      display_name: "Member",
      status: "active",
      email_verified: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("routes an incomplete membership to onboarding before rendering the dashboard", async () => {
    mockApi.workspaceContext.mockResolvedValue({
      data: {
        workspace_id: workspace.id,
        role: "owner",
        permissions: ["workspace.read"],
        onboarding_completed: false,
      },
    });

    renderShell();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/w/analytics/onboarding",
      ),
    );
  });

  it("returns a completed membership from onboarding to the dashboard", async () => {
    mockLocation.pathname = "/w/analytics/onboarding";
    mockApi.workspaceContext.mockResolvedValue({
      data: {
        workspace_id: workspace.id,
        role: "owner",
        permissions: ["workspace.read"],
        onboarding_completed: true,
      },
    });

    renderShell();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/w/analytics/overview"),
    );
  });

  it("allows an owner to open data sources during setup only through the setup link", async () => {
    mockLocation.pathname = "/w/analytics/data-sources";
    mockLocation.search = "?onboarding=1";
    mockApi.workspaceContext.mockResolvedValue({
      data: {
        workspace_id: workspace.id,
        role: "owner",
        permissions: ["workspace.read", "data_sources.read"],
        onboarding_completed: false,
      },
    });

    renderShell();

    await waitFor(() =>
      expect(screen.getByText("Workspace route")).toBeInTheDocument(),
    );
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("keeps the unfinished workspace setup route as the default destination", async () => {
    mockLocation.pathname = "/w/analytics/data-sources";
    mockApi.workspaceContext.mockResolvedValue({
      data: {
        workspace_id: workspace.id,
        role: "owner",
        permissions: ["workspace.read", "data_sources.read"],
        onboarding_completed: false,
      },
    });

    renderShell();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        "/w/analytics/onboarding",
      ),
    );
  });
});
