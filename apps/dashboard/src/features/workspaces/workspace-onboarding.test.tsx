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
    discoverWorkspaceAIModels: vi.fn(),
    connectWorkspaceAI: vi.fn(),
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
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/w/analytics/overview"),
    );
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
  it("allows optional model setup and requests consent before paid verification", async () => {
    mockAccess.role = "owner";
    mockApi.workspaceOnboarding.mockResolvedValue({
      data: {
        is_owner: true,
        ai_connection_enabled: true,
        ai_connection: null,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: false,
        team_status: "not_started",
        source_status: "not_started",
        source_id: null,
      },
    });
    mockApi.discoverWorkspaceAIModels.mockResolvedValue({
      data: ["claude-test"],
    });
    mockApi.connectWorkspaceAI.mockResolvedValue({
      data: {
        provider: "anthropic",
        model: "claude-test",
        verified_at: "2026-12-22T12:00:00Z",
      },
    });
    renderOnboarding();

    const key = await screen.findByLabelText("Provider API key");
    expect(key.getAttribute("type")).toBe("password");
    expect(
      screen.getByRole("button", { name: "Set up AI later" }),
    ).toBeDefined();
    expect(
      screen
        .getByRole("button", { name: /Preferences/ })
        .hasAttribute("disabled"),
    ).toBe(false);
    fireEvent.change(key, { target: { value: "mock-provider-key" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Find available models" }),
    );
    const model = await screen.findByLabelText("Default text model");
    fireEvent.change(model, { target: { value: "claude-test" } });
    const submit = screen.getByRole("button", {
      name: "Verify and save model",
    });
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(mockApi.connectWorkspaceAI).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Authorize one short test/ }),
    );
    fireEvent.click(submit);

    await waitFor(() =>
      expect(mockApi.connectWorkspaceAI).toHaveBeenCalledWith("workspace-1", {
        provider: "anthropic",
        api_key: "mock-provider-key",
        model: "claude-test",
        authorize_test_inference: true,
      }),
    );
    expect(
      await screen.findByLabelText("Default sync mode for new sources"),
    ).toBeDefined();
    expect(screen.queryByDisplayValue("mock-provider-key")).toBeNull();
  });
  it("can skip AI and continue without sending anything to a provider", async () => {
    mockAccess.role = "owner";
    mockApi.workspaceOnboarding.mockResolvedValue({
      data: {
        is_owner: true,
        ai_connection_enabled: true,
        ai_connection: null,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: false,
        team_status: "not_started",
        source_status: "not_started",
        source_id: null,
      },
    });
    renderOnboarding();
    fireEvent.click(
      await screen.findByRole("button", { name: "Set up AI later" }),
    );
    expect(
      await screen.findByLabelText("Default sync mode for new sources"),
    ).toBeDefined();
    expect(mockApi.discoverWorkspaceAIModels).not.toHaveBeenCalled();
    expect(mockApi.connectWorkspaceAI).not.toHaveBeenCalled();
  });
});
