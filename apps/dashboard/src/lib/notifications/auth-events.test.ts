import { beforeEach, describe, expect, it, vi } from "vitest";

const notifyMocks = vi.hoisted(() => ({
  success: vi.fn(() => "success-id"),
  error: vi.fn<(title: string, options?: Record<string, unknown>) => string>(),
  warning: vi.fn(() => "warning-id"),
  info: vi.fn(() => "info-id"),
  loading: vi.fn(() => "loading-id"),
}));

vi.mock("../notifications", () => ({ notify: notifyMocks }));
import { authNotify, resolveAuthNotification } from "./auth-events";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("authentication notification events", () => {
  it("uses fixed safe copy and operation-scoped deduplication", () => {
    const notification = resolveAuthNotification("WORKSPACE_CREATED", {
      operationId: "workspace-123",
    });

    expect(notification).toMatchObject({
      eventCode: "WORKSPACE_CREATED",
      type: "success",
      title: "Workspace created",
      description: "Your workspace was created.",
      id: "auth:WORKSPACE_CREATED:workspace-123",
      dedupeKey: "auth:WORKSPACE_CREATED:workspace-123",
    });
    expect(
      resolveAuthNotification("WORKSPACE_CREATED", {
        operationId: "<script>alert(1)</script>",
      }).dedupeKey,
    ).toBe("auth:WORKSPACE_CREATED:shared");
  });

  it("emits only toast-eligible events through the shared notification API", () => {
    expect(
      authNotify.emit("WORKSPACE_CREATED", {
        operationId: "workspace-123",
      }),
    ).toBe("success-id");
    expect(notifyMocks.success).toHaveBeenCalledWith(
      "Workspace created",
      expect.objectContaining({
        id: "auth:WORKSPACE_CREATED:workspace-123",
        dedupeKey: "auth:WORKSPACE_CREATED:workspace-123",
        duration: 4000,
      }),
    );

    expect(authNotify.emit("AUTH_SESSION_EXPIRED")).toBeNull();
    expect(notifyMocks.warning).not.toHaveBeenCalled();
  });

  it("uses only the allowlisted sign-in action", () => {
    authNotify.emit("AUTH_LOGOUT_FAILED");

    const options = notifyMocks.error.mock.calls[0]?.[1];
    expect(options).toEqual(
      expect.objectContaining({
        action: expect.objectContaining({
          label: "Sign in again",
          onClick: expect.any(Function),
        }),
      }),
    );
  });
});
