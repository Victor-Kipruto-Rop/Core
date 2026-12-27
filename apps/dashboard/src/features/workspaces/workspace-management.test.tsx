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
import type { Workspace } from "@/lib/api/client";
import { WorkspaceManagement } from "./workspace-management";

const { mockApi, mockRouter } = vi.hoisted(() => ({
  mockApi: {
    workspaceLifecycle: vi.fn(),
    workspaceUsage: vi.fn(),
    workspaceMembers: vi.fn(),
    roles: vi.fn(),
    updateWorkspaceLimits: vi.fn(),
    updateWorkspaceStatus: vi.fn(),
    updateWorkspace: vi.fn(),
    updateWorkspaceMember: vi.fn(),
    removeWorkspaceMember: vi.fn(),
    transferWorkspaceOwnership: vi.fn(),
    deleteWorkspace: vi.fn(),
  },
  mockRouter: { replace: vi.fn() },
}));

vi.mock("@/lib/api/client", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/api/client")>(
      "@/lib/api/client",
    );
  return { ...actual, api: mockApi };
});

vi.mock("next/navigation", () => ({ useRouter: () => mockRouter }));

const workspace: Workspace = {
  id: "workspace-1",
  name: "Research",
  slug: "research",
  description: "Research data",
  status: "active",
  workspace_type: "individual",
  organization_profile: null,
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const usage = {
  active_members: 1,
  pending_invitations: 0,
  data_sources: 2,
  pipelines: 3,
  datasets: 4,
  embedding_tokens_this_month: 100,
  embedding_cost_micros_this_month: 2_000_000,
  max_members: null,
  monthly_embedding_token_limit: 1000,
  monthly_embedding_budget_micros: 20_000_000,
};

function renderManagement(
  currentWorkspace: Workspace = workspace,
  permissions = new Set([
    "workspace.read",
    "workspace.update",
    "workspace.delete",
    "workspace.transfer_ownership",
    "members.read",
    "members.update",
    "members.remove",
    "audit_logs.read",
  ]),
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceManagement
        workspace={currentWorkspace}
        permissions={permissions}
      />
    </QueryClientProvider>,
  );
}

describe("workspace management", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.workspaceLifecycle.mockResolvedValue({
      workspace_id: workspace.id,
      status: "active",
      is_owner: true,
    });
    mockApi.workspaceUsage.mockResolvedValue(usage);
    mockApi.workspaceMembers.mockResolvedValue([]);
    mockApi.roles.mockResolvedValue({ data: [] });
    mockApi.updateWorkspaceLimits.mockResolvedValue({});
    mockApi.updateWorkspaceStatus.mockResolvedValue({});
    mockApi.updateWorkspace.mockResolvedValue({});
    mockApi.updateWorkspaceMember.mockResolvedValue({});
    mockApi.removeWorkspaceMember.mockResolvedValue({});
    mockApi.transferWorkspaceOwnership.mockResolvedValue({});
    mockApi.deleteWorkspace.mockResolvedValue({});
  });

  afterEach(() => cleanup());

  it("shows measured usage and saves enforced workspace limits", async () => {
    renderManagement();

    expect(await screen.findByText("$2.00 / $20.00")).toBeInTheDocument();
    fireEvent.change(
      screen.getByLabelText("Maximum active members (blank means unlimited)"),
      { target: { value: "5" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));

    await waitFor(() =>
      expect(mockApi.updateWorkspaceLimits).toHaveBeenCalledWith(workspace.id, {
        max_members: 5,
        monthly_embedding_token_limit: 1000,
        monthly_embedding_budget_micros: 20_000_000,
      }),
    );
  });

  it("lets an owner reactivate a suspended workspace", async () => {
    mockApi.workspaceLifecycle.mockResolvedValue({
      workspace_id: workspace.id,
      status: "suspended",
      is_owner: true,
    });
    renderManagement({ ...workspace, status: "suspended" }, new Set());

    fireEvent.click(
      await screen.findByRole("button", { name: "Reactivate workspace" }),
    );

    await waitFor(() =>
      expect(mockApi.updateWorkspaceStatus).toHaveBeenCalledWith(
        workspace.id,
        "active",
      ),
    );
  });
});
