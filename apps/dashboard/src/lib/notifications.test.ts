import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, errorMessage } from "./api/errors";

const mocks = vi.hoisted(() => ({
  success: vi.fn(() => 1),
  error: vi.fn(() => 2),
  warning: vi.fn(() => 3),
  info: vi.fn(() => 4),
  loading: vi.fn(() => 5),
  promise: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: mocks }));
import { notify } from "./notifications";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("notifications", () => {
  it("maps API errors without exposing server messages", () => {
    expect(errorMessage(new ApiError("secret", 500, "X", null))).toBe(
      "Something went wrong. Please try again.",
    );
    expect(errorMessage(new ApiError("secret", 403, "X", null))).toContain(
      "permission",
    );
  });
  it("shows only sanitized correlation identifiers", () => {
    notify.fromError(new ApiError("secret", 500, "X", "valid-id"), {
      dedupeKey: "test-a",
    });
    expect(mocks.error).toHaveBeenCalledWith(
      "Something went wrong. Please try again.",
      expect.objectContaining({ description: "Reference: valid-id" }),
    );
    notify.fromError(new ApiError("secret", 500, "X", "bad <script>"), {
      dedupeKey: "test-b",
    });
    expect(mocks.error).toHaveBeenLastCalledWith(
      "Something went wrong. Please try again.",
      expect.objectContaining({ description: undefined }),
    );
  });
  it("deduplicates and supports actions and dismissal", () => {
    const onClick = vi.fn();
    notify.warning("Wait", {
      dedupeKey: "same",
      action: { label: "Retry", onClick },
    });
    notify.warning("Wait", { dedupeKey: "same" });
    expect(mocks.warning).toHaveBeenCalledTimes(1);
    expect(mocks.warning).toHaveBeenCalledWith(
      "Wait",
      expect.objectContaining({ action: { label: "Retry", onClick } }),
    );
    notify.dismiss(3);
    expect(mocks.dismiss).toHaveBeenCalledWith(3);
  });
  it("keeps loading visible until updated", () => {
    notify.loading("Working", { dedupeKey: "load" });
    expect(mocks.loading).toHaveBeenCalledWith(
      "Working",
      expect.objectContaining({ duration: Infinity }),
    );
    notify.update(5, "Done", "success");
    expect(mocks.success).toHaveBeenCalledWith(
      "Done",
      expect.objectContaining({ id: 5 }),
    );
  });
  it("does not deduplicate separate events without an explicit key", () => {
    notify.success("Saved.");
    notify.success("Saved.");
    expect(mocks.success).toHaveBeenCalledTimes(2);
  });
  it("dismisses every notification and clears deduplication state", () => {
    notify.success("Saved.", { dedupeKey: "dismiss-all" });
    notify.dismissAll();

    expect(mocks.dismiss).toHaveBeenCalledWith();
    notify.success("Saved.", { dedupeKey: "dismiss-all" });
    expect(mocks.success).toHaveBeenCalledTimes(2);
  });
});
