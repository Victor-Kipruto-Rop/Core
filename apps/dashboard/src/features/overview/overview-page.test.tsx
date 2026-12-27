import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mockApi = vi.hoisted(() => ({
  workspaceSummary: vi.fn(),
  readiness: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-id", slug: "workspace", description: null },
    permissions: new Set<string>(),
  }),
}));

import { OverviewPage } from "./overview-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("keeps dependency diagnostics visible when the workspace summary fails", async () => {
  mockApi.workspaceSummary.mockRejectedValue(new Error("Summary unavailable"));
  mockApi.readiness.mockResolvedValue({
    status: "degraded",
    dependencies: [
      { name: "qdrant", status: "unhealthy", detail: "Connection refused" },
    ],
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <OverviewPage workspaceSlug="workspace" />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeVisible();
  expect(
    await screen.findByText("Platform dependencies are degraded."),
  ).toBeVisible();
  expect(screen.getByText("qdrant: Connection refused")).toBeVisible();
});
