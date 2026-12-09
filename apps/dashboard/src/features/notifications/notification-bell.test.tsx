import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockApi = vi.hoisted(() => ({
  notificationUnreadCount: vi.fn().mockResolvedValue({ count: 0 }),
  notifications: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    limit: 5,
    offset: 0,
  }),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));

import { NotificationBell } from "./notification-bell";

class EventSourceStub {
  static instance: EventSourceStub | undefined;
  listeners = new Map<string, EventListener>();
  closed = false;

  constructor(readonly url: string) {
    EventSourceStub.instance = this;
  }

  addEventListener(type: string, listener: EventListener): void {
    this.listeners.set(type, listener);
  }

  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }

  close(): void {
    this.closed = true;
  }
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("notification bell updates", () => {
  it("refreshes workspace inbox queries from authenticated stream events", async () => {
    vi.stubGlobal("EventSource", EventSourceStub);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <NotificationBell
          workspaceId="workspace-id"
          workspaceSlug="workspace"
        />
      </QueryClientProvider>,
    );

    const stream = EventSourceStub.instance;
    expect(stream).toBeDefined();
    if (!stream) throw new Error("Expected the notification stream to open.");
    expect(stream.url).toBe(
      "/api/backend/workspaces/workspace-id/notifications/stream",
    );
    const refresh = stream.listeners.get("refresh");
    expect(refresh).toBeDefined();
    await act(async () => {
      refresh?.(new Event("refresh"));
    });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["notifications", "workspace-id"],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["notification-count", "workspace-id"],
    });

    unmount();
    expect(stream.closed).toBe(true);
  });
});
