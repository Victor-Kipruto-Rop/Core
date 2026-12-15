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
import { DashboardShell } from "./dashboard-shell";

const { mockApi, mockRouter, mockLocation } = vi.hoisted(() => ({
  mockApi: {
    workspaces: vi.fn(),
    me: vi.fn(),
    workspaceContext: vi.fn(),
    readiness: vi.fn(),
    projects: vi.fn(),
    projectEnvironments: vi.fn(),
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
    window.localStorage.clear();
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
      expect(mockRouter.replace).toHaveBeenCalledWith("/onboarding/analytics"),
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

    const { container } = renderShell();

    await waitFor(() =>
      expect(screen.getByText("Workspace route")).toBeInTheDocument(),
    );
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(container.querySelector(".app-shell")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to setup" })).toHaveAttribute(
      "href",
      "/onboarding/analytics",
    );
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
      expect(mockRouter.replace).toHaveBeenCalledWith("/onboarding/analytics"),
    );
  });

  it("shows dependency status when the workspace list fails", async () => {
    mockApi.workspaces.mockRejectedValue(new Error("Connection refused"));
    mockApi.readiness.mockResolvedValue({
      status: "degraded",
      dependencies: [
        { name: "qdrant", status: "unhealthy", detail: "Connection refused" },
      ],
    });

    renderShell();

    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
    expect(
      await screen.findByText("Platform dependencies are degraded."),
    ).toBeVisible();
    expect(screen.getByText("qdrant: Connection refused")).toBeVisible();
  });

  it("switches and persists the active project and environment", async () => {
    mockApi.workspaceContext.mockResolvedValue({
      data: {
        workspace_id: workspace.id,
        role: "owner",
        permissions: ["workspace.read", "projects.read"],
        onboarding_completed: true,
      },
    });
    mockApi.projects.mockResolvedValue(
      ["project-1", "project-2"].map((id) => ({
        id,
        workspace_id: workspace.id,
        name: `${id} Analytics`,
        description: null,
        created_by: "user-1",
        status: "active",
        archived_at: null,
        access_role: "admin",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      })),
    );
    mockApi.projectEnvironments.mockImplementation(
      async (_workspaceId: string, projectId: string) =>
        ["development", "staging", "production"].map((name) => ({
          id: `${projectId}-${name}`,
          project_id: projectId,
          name,
          configuration: {},
          cpu_millis: null,
          memory_mb: null,
          storage_mb: null,
          max_concurrent_runs: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        })),
    );

    renderShell();

    const projectSelect = await screen.findByRole("combobox", {
      name: "Active project context",
    });
    await waitFor(() => expect(projectSelect).toHaveValue("project-1"));
    fireEvent.change(projectSelect, { target: { value: "project-2" } });
    await waitFor(() => expect(projectSelect).toHaveValue("project-2"));
    fireEvent.change(
      screen.getByRole("combobox", { name: "Active environment context" }),
      { target: { value: "production" } },
    );

    expect(
      window.localStorage.getItem(`core.active-project.${workspace.id}`),
    ).toBe("project-2");
    expect(
      window.localStorage.getItem(`core.active-environment.${workspace.id}`),
    ).toBe("production");
  });
});
