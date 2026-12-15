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
import type { Project, ProjectEnvironment } from "@/lib/api/client";
import { ProjectsPage } from "./projects-page";

const { mockApi, mockWorkspaceScope } = vi.hoisted(() => ({
  mockApi: {
    projects: vi.fn(),
    projectEnvironments: vi.fn(),
    projectEnvironmentVariables: vi.fn(),
    projectMembers: vi.fn(),
    workspaceMembers: vi.fn(),
  },
  mockWorkspaceScope: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("./hooks", () => ({
  useWorkspaceScope: (...args: unknown[]) => mockWorkspaceScope(...args),
}));

const workspace = {
  id: "workspace-1",
  slug: "research",
  name: "Research",
  status: "active",
};

const project: Project = {
  id: "project-1",
  workspace_id: workspace.id,
  name: "Research project",
  description: null,
  created_by: "user-1",
  status: "active",
  archived_at: null,
  access_role: "admin",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const environments: ProjectEnvironment[] = [
  "development",
  "staging",
  "production",
].map((name) => ({
  id: `${name}-1`,
  project_id: project.id,
  name: name as ProjectEnvironment["name"],
  configuration: { tier: name },
  cpu_millis: null,
  memory_mb: null,
  storage_mb: null,
  max_concurrent_runs: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectsPage workspaceSlug={workspace.slug} />
    </QueryClientProvider>,
  );
}

describe("projects and environments page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.localStorage.clear();
    mockWorkspaceScope.mockReturnValue({
      workspace,
      permissions: new Set([
        "workspace.read",
        "projects.read",
        "projects.create",
        "members.read",
      ]),
      accessQuery: {
        isPending: false,
        isError: false,
        refetch: vi.fn(),
      },
    });
    mockApi.projects.mockResolvedValue([project]);
    mockApi.projectEnvironments.mockResolvedValue(environments);
    mockApi.projectEnvironmentVariables.mockResolvedValue([]);
    mockApi.projectMembers.mockResolvedValue([]);
    mockApi.workspaceMembers.mockResolvedValue([]);
  });

  afterEach(() => cleanup());

  it("switches environments and persists the selected project", async () => {
    renderPage();

    fireEvent.change(await screen.findByLabelText("Active project"), {
      target: { value: project.id },
    });
    expect(
      await screen.findByLabelText("Environment configuration"),
    ).toHaveValue('{\n  "tier": "development"\n}');

    fireEvent.change(screen.getByLabelText("Active environment"), {
      target: { value: "production" },
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Environment configuration")).toHaveValue(
        '{\n  "tier": "production"\n}',
      ),
    );
    expect(window.localStorage.getItem("core.active-project.workspace-1")).toBe(
      project.id,
    );
  });
});
