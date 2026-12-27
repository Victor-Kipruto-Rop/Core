import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const readiness = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ api: { readiness } }));

import { FoundationReadiness } from "./foundation-readiness";

function renderReadiness() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <FoundationReadiness />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("foundation readiness", () => {
  it("shows the real healthy response", async () => {
    readiness.mockResolvedValue({ status: "ready", dependencies: [] });
    renderReadiness();
    expect(
      await screen.findByText("Platform dependencies are healthy."),
    ).toBeVisible();
  });

  it("shows failed dependency details and recovers on retry", async () => {
    readiness
      .mockResolvedValueOnce({
        status: "degraded",
        dependencies: [
          { name: "qdrant", status: "unhealthy", detail: "HTTP 503" },
        ],
      })
      .mockResolvedValueOnce({ status: "ready", dependencies: [] });
    renderReadiness();
    expect(
      await screen.findByText("Platform dependencies are degraded."),
    ).toBeVisible();
    expect(screen.getByText("qdrant: HTTP 503")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry readiness check" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Platform dependencies are healthy."),
      ).toBeVisible(),
    );
  });

  it("offers a retry when the health request fails", async () => {
    readiness
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({
        status: "ready",
        dependencies: [],
      });
    renderReadiness();
    expect(
      await screen.findByText("Platform readiness could not be checked."),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry readiness check" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Platform dependencies are healthy."),
      ).toBeVisible(),
    );
  });
});
