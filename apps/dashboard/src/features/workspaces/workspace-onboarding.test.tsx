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
    updateWorkspace: vi.fn(),
    projects: vi.fn(),
    createProject: vi.fn(),
    storageConnections: vi.fn(),
    pipelines: vi.fn(),
    roles: vi.fn(),
    invitations: vi.fn(),
  },
  mockRouter: { replace: vi.fn() },
  mockAccess: { role: "viewer", onboarding_completed: false },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

vi.mock("@/features/workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: {
      id: "workspace-1",
      name: "Analytics",
      slug: "analytics",
      description: null,
      workspace_type: "individual",
      organization_profile: null,
      settings: {},
    },
    workspaceQuery: {
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    },
    accessQuery: {
      data: {
        role: mockAccess.role,
        onboarding_completed: mockAccess.onboarding_completed,
        permissions: ["workspace.read"],
      },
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
    mockAccess.onboarding_completed = false;
    mockApi.roles.mockResolvedValue({ data: [] });
    mockApi.invitations.mockResolvedValue([]);
    mockApi.projects.mockResolvedValue([]);
    mockApi.createProject.mockResolvedValue({ data: {} });
    mockApi.storageConnections.mockResolvedValue([]);
    mockApi.pipelines.mockResolvedValue({
      data: [],
      pagination: { total_items: 0 },
    });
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

  it("redirects completed memberships away from onboarding", async () => {
    mockAccess.onboarding_completed = true;

    renderOnboarding();

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/w/analytics/overview"),
    );
    expect(mockApi.workspaceOnboarding).not.toHaveBeenCalled();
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

  it("creates the first project and persists infrastructure and optional setup skips", async () => {
    mockAccess.role = "owner";
    let createdProject:
      | {
          id: string;
          workspace_id: string;
          name: string;
          description: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    mockApi.workspaceOnboarding.mockResolvedValue({
      data: {
        is_owner: true,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: true,
        team_status: "skipped",
        source_status: "skipped",
        source_id: null,
      },
    });
    mockApi.projects.mockImplementation(async () =>
      createdProject ? [createdProject] : [],
    );
    mockApi.createProject.mockImplementation(async (_workspaceId, payload) => {
      createdProject = {
        id: "project-1",
        workspace_id: "workspace-1",
        name: payload.name,
        description: payload.description,
        created_by: "user-1",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      };
      return { data: createdProject };
    });
    mockApi.updateWorkspace.mockImplementation(
      async (_workspaceId, payload) => ({
        data: {
          id: "workspace-1",
          name: "Analytics",
          slug: "analytics",
          status: "active",
          settings: payload.settings,
        },
      }),
    );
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
    mockApi.workspaceOnboardingReadiness.mockResolvedValue({
      data: { ready: true, blockers: [] },
    });
    mockApi.completeWorkspaceOnboarding.mockResolvedValue({
      data: { workspace_id: "workspace-1", onboarding_completed: true },
    });

    renderOnboarding();

    fireEvent.change(await screen.findByLabelText("Project name *"), {
      target: { value: "First project" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create project" }));

    await screen.findByRole("heading", {
      name: "Choose your storage infrastructure",
    });
    expect(mockApi.createProject).toHaveBeenCalledWith("workspace-1", {
      name: "First project",
      description: null,
    });

    fireEvent.click(screen.getByRole("button", { name: "Save selection" }));
    await screen.findByRole("heading", { name: "Connect a data source" });
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await screen.findByRole("heading", {
      name: "Configure your first destination",
    });
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await screen.findByRole("heading", { name: "Create your first pipeline" });
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await screen.findByRole("heading", { name: "Review workspace" });

    expect(mockApi.updateWorkspace).toHaveBeenCalledWith(
      "workspace-1",
      expect.objectContaining({
        settings: expect.objectContaining({
          onboarding: expect.objectContaining({
            infrastructure_provider: "minio",
            destination_skipped: true,
            pipeline_skipped: true,
          }),
        }),
      }),
    );
    expect(screen.getAllByText("Skipped", { selector: "dd" })).toHaveLength(4);
    const completeButton = screen.getByRole("button", {
      name: "Complete onboarding",
    });
    await waitFor(() => expect(completeButton).toBeEnabled());
    fireEvent.click(completeButton);
    await waitFor(() =>
      expect(mockApi.completeWorkspaceOnboarding).toHaveBeenCalledWith(
        "workspace-1",
      ),
    );
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/w/analytics/overview"),
    );
  });
});
