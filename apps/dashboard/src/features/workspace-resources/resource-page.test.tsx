import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResourcePage } from "./resource-page";

const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  workspaceApiKeys: vi.fn(),
  pipelines: vi.fn(),
  pipelineSchedules: vi.fn(),
}));

vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "tenant-a", name: "Research" },
    workspaceQuery: { isPending: false, isError: false },
    accessQuery: { isPending: false, isError: false },
    permissions: mocks.permissions,
  }),
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    workspaceApiKeys: mocks.workspaceApiKeys,
    pipelines: mocks.pipelines,
    pipelineSchedules: mocks.pipelineSchedules,
  },
}));

function mount(section: "api-keys" | "schedules") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ResourcePage workspaceSlug="research" section={section} />
    </QueryClientProvider>,
  );
}

describe("Core sidebar resources", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.permissions.clear();
  });

  it("does not request API keys without the read permission", () => {
    mount("api-keys");
    expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
    expect(mocks.workspaceApiKeys).not.toHaveBeenCalled();
  });

  it("shows only metadata from the selected workspace", async () => {
    mocks.permissions.add("api_keys.read");
    mocks.workspaceApiKeys.mockResolvedValue([
      {
        id: "key-1",
        name: "Analytics worker",
        key_prefix: "core_demo",
        status: "active",
        permission_keys: ["datasets.read"],
        expires_at: null,
        last_used_at: null,
        secret: "must-not-render",
      },
    ]);
    mount("api-keys");
    expect(await screen.findByText("Analytics worker")).toBeInTheDocument();
    expect(screen.getByText("core_demo")).toBeInTheDocument();
    expect(screen.queryByText("must-not-render")).not.toBeInTheDocument();
    expect(mocks.workspaceApiKeys).toHaveBeenCalledWith(
      "tenant-a",
      expect.any(AbortSignal),
    );
  });

  it("loads schedules only for an explicitly selected pipeline", async () => {
    mocks.permissions.add("pipelines.read");
    mocks.pipelines.mockResolvedValue({
      data: [{ id: "orders", name: "Orders" }],
      pagination: { total_pages: 1 },
    });
    mocks.pipelineSchedules.mockResolvedValue([
      {
        id: "every-hour",
        cron_expression: "0 * * * *",
        timezone: "UTC",
        enabled: true,
        next_run_at: null,
      },
    ]);
    mount("schedules");
    await screen.findByRole("option", { name: "Orders" });
    expect(mocks.pipelineSchedules).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Pipeline" }), {
      target: { value: "orders" },
    });
    expect(await screen.findByText("0 * * * *")).toBeInTheDocument();
    expect(mocks.pipelineSchedules).toHaveBeenCalledWith(
      "tenant-a",
      "orders",
      expect.any(AbortSignal),
    );
    expect(
      screen.getByRole("link", { name: /open pipeline/i }),
    ).toHaveAttribute("href", "/w/research/pipelines/orders#schedules");
  });

  it("retries a failed inventory request without replacing the error with sample data", async () => {
    mocks.permissions.add("api_keys.read");
    mocks.workspaceApiKeys
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValueOnce([]);
    mount("api-keys");
    const retry = await screen.findByRole("button", { name: "Try again" });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(mocks.workspaceApiKeys).toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByText("No api keys to show")).toBeInTheDocument();
  });
});
