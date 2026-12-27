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
import { PendingWorkspaceInvitations } from "./pending-workspace-invitations";

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    acceptPendingInvitation: vi.fn(),
    rejectPendingInvitation: vi.fn(),
  },
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

const invitations = [
  {
    id: "invitation-1",
    workspace_id: "workspace-1",
    workspace_name: "Research",
    role_name: "Analyst",
    invited_by: "Workspace owner",
    expires_at: "2027-01-01T00:00:00+00:00",
  },
];

function renderInvitations() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PendingWorkspaceInvitations invitations={invitations} />
    </QueryClientProvider>,
  );
}

describe("pending workspace invitation decisions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.rejectPendingInvitation.mockResolvedValue({
      data: { status: "rejected", already_rejected: false },
    });
  });

  afterEach(() => cleanup());

  it("allows the verified recipient to decline an invitation", async () => {
    renderInvitations();

    fireEvent.click(screen.getByRole("button", { name: "Decline" }));

    await waitFor(() =>
      expect(mockApi.rejectPendingInvitation).toHaveBeenCalledWith(
        "invitation-1",
      ),
    );
    expect(await screen.findByText(/Expires/)).toBeInTheDocument();
  });
});
