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
  notificationPreferences: vi.fn().mockResolvedValue([]),
  notificationChannels: vi.fn().mockResolvedValue([]),
  notificationDeliveries: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    limit: 25,
    offset: 0,
  }),
  createNotificationChannel: vi.fn().mockResolvedValue({ id: "channel-id" }),
  testNotificationChannel: vi.fn(),
  disableNotificationChannel: vi.fn(),
  saveNotificationPreference: vi
    .fn()
    .mockResolvedValue({ id: "preference-id" }),
  removeNotificationPreference: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

import { NotificationSettings } from "./notification-settings";

function renderSettings(canManage = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationSettings workspaceId="workspace-id" canManage={canManage} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("notification settings", () => {
  it("creates a signed webhook through the API and clears its secret input", async () => {
    renderSettings();
    fireEvent.change(screen.getByRole("textbox", { name: "Channel name" }), {
      target: { value: "Operations" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Channel type" }), {
      target: { value: "webhook" },
    });
    fireEvent.change(screen.getByLabelText("Webhook URL"), {
      target: { value: "https://hooks.example.test/events" },
    });
    fireEvent.change(screen.getByLabelText("Signing secret"), {
      target: { value: "test-signing-material" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add channel" }));

    await waitFor(() =>
      expect(mockApi.createNotificationChannel).toHaveBeenCalledWith(
        "workspace-id",
        {
          name: "Operations",
          channel_type: "webhook",
          url: "https://hooks.example.test/events",
          signing_secret: "test-signing-material",
        },
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Signing secret")).toHaveValue(""),
    );
  });

  it("does not expose channel administration without the manage permission", async () => {
    renderSettings(false);

    expect(
      screen.queryByRole("heading", { name: "Delivery channels" }),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockApi.notificationPreferences).toHaveBeenCalledWith(
        "workspace-id",
        expect.any(AbortSignal),
      );
    });
    expect(mockApi.notificationChannels).not.toHaveBeenCalled();
    expect(mockApi.notificationDeliveries).not.toHaveBeenCalled();
  });
});
