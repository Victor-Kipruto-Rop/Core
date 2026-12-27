import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockApi = vi.hoisted(() => ({
  notificationAlerts: vi.fn(),
  workspaceMembers: vi.fn(),
  acknowledgeNotificationAlert: vi.fn(),
  assignNotificationAlert: vi.fn(),
  silenceNotificationAlert: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("@/features/workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-id" },
    workspaceQuery: { isPending: false, isError: false },
    accessQuery: { data: {}, isPending: false, isError: false },
    permissions: new Set(["workspace.read", "notifications.manage"]),
  }),
}));
vi.mock("@/lib/notifications", () => ({
  notify: { success: vi.fn(), error: vi.fn() },
}));

import { NotificationAlertsPage } from "./notification-alerts-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("workspace notification alerts", () => {
  it("loads scoped alerts and sends acknowledge and silence actions to the API", async () => {
    mockApi.notificationAlerts.mockResolvedValue({
      items: [
        {
          id: "alert-id",
          rule_id: "rule-id",
          source: "workspace_metric",
          alert_name: "Failed pipelines",
          severity: "warning",
          status: "firing",
          summary: "Threshold reached",
          description: null,
          value: 2,
          assigned_to: null,
          started_at: "2026-12-13T00:00:00Z",
          last_seen_at: "2026-12-13T00:00:00Z",
          acknowledged_at: null,
          silenced_until: null,
          escalation_level: 0,
          resolved_at: null,
        },
      ],
      total: 1,
    });
    mockApi.workspaceMembers.mockResolvedValue([]);
    mockApi.acknowledgeNotificationAlert.mockResolvedValue({});
    mockApi.silenceNotificationAlert.mockResolvedValue({});
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <NotificationAlertsPage workspaceSlug="team" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Failed pipelines")).toBeInTheDocument();
    expect(mockApi.notificationAlerts).toHaveBeenCalledWith(
      "workspace-id",
      undefined,
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    await waitFor(() =>
      expect(mockApi.acknowledgeNotificationAlert).toHaveBeenCalledWith(
        "workspace-id",
        "alert-id",
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Silence for one hour" }),
    );
    await waitFor(() =>
      expect(mockApi.silenceNotificationAlert).toHaveBeenCalledWith(
        "workspace-id",
        "alert-id",
        expect.any(String),
      ),
    );
  });
});
