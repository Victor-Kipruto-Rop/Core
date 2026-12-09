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
import { WorkspaceOnboarding } from "./workspace-onboarding";

const { mockApi, mockRouter, mockAccess } = vi.hoisted(() => ({
  mockApi: {
    completeWorkspaceOnboarding: vi.fn(),
    workspaceOnboarding: vi.fn(),
    updateWorkspaceOnboardingPreferences: vi.fn(),
    updateWorkspaceOnboardingStep: vi.fn(),
    workspaceOnboardingReadiness: vi.fn(),
    roles: vi.fn(),
    invitations: vi.fn(),
  },
  mockRouter: { replace: vi.fn() },
  mockAccess: { role: "viewer" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

vi.mock("@/features/workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-1", name: "Analytics" },
    workspaceQuery: {
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
    accessQuery: {
      data: { role: mockAccess.role, permissions: ["workspace.read"] },
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
  }),
}));

function renderOnboarding() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceOnboarding slug="analytics" />
    </QueryClientProvider>,
  );
}

describe("workspace onboarding", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAccess.role = "viewer";
    mockApi.roles.mockResolvedValue({ data: [] });
    mockApi.invitations.mockResolvedValue([]);
    mockApi.completeWorkspaceOnboarding.mockResolvedValue({
      data: { workspace_id: "workspace-1", onboarding_completed: true },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("persists onboarding completion before opening the workspace", async () => {
    renderOnboarding();

    fireEvent.click(
      screen.getByRole("button", { name: "Open workspace dashboard" }),
    );

    await waitFor(() =>
      expect(mockApi.completeWorkspaceOnboarding).toHaveBeenCalledWith(
        "workspace-1",
      ),
    );
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/"));
  });

  it("saves the required workspace preferences for an owner", async () => {
    mockAccess.role = "owner";
    mockApi.workspaceOnboarding.mockResolvedValue({
      data: {
        is_owner: true,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: false,
        team_status: "not_started",
        source_status: "not_started",
        source_id: null,
      },
    });
    mockApi.updateWorkspaceOnboardingPreferences.mockResolvedValue({
      data: {
        preferences: { default_sync_mode: "incremental" },
        preferences_completed: true,
      },
    });

    renderOnboarding();

    fireEvent.change(
      await screen.findByRole("combobox", {
        name: "Default sync mode for new sources",
      }),
      { target: { value: "incremental" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));

    await waitFor(() =>
      expect(mockApi.updateWorkspaceOnboardingPreferences).toHaveBeenCalledWith(
        "workspace-1",
        { default_sync_mode: "incremental" },
      ),
    );
  });

  it("allows an owner to explicitly skip invitations when team data cannot load", async () => {
    mockAccess.role = "owner";
    mockApi.workspaceOnboarding.mockResolvedValue({
      data: {
        is_owner: true,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: true,
        team_status: "not_started",
        source_status: "skipped",
        source_id: null,
      },
    });
    mockApi.roles.mockRejectedValue(new Error("Roles unavailable"));
    mockApi.invitations.mockRejectedValue(new Error("Invitations unavailable"));
    mockApi.updateWorkspaceOnboardingStep.mockResolvedValue({
      data: {
        is_owner: true,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: true,
        team_status: "skipped",
        source_status: "skipped",
        source_id: null,
      },
    });

    renderOnboarding();

    fireEvent.click(
      await screen.findByRole("button", { name: "Skip team setup" }),
    );

    await waitFor(() =>
      expect(mockApi.updateWorkspaceOnboardingStep).toHaveBeenCalledWith(
        "workspace-1",
        { step: "team", status: "skipped" },
      ),
    );
  });
});
