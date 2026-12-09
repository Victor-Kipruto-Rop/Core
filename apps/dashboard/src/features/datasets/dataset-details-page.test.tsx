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
  dataset: vi.fn(),
  datasetVersions: vi.fn(),
  datasetLineage: vi.fn(),
  fieldClassifications: vi.fn(),
  updateFieldClassification: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-1", name: "Analytics", slug: "analytics" },
    permissions: new Set(["datasets.read", "datasets.update"]),
  }),
}));

import { DatasetDetailsPage } from "./dataset-details-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("dataset field classification review", () => {
  it("persists an authorized review through the API", async () => {
    mockApi.dataset.mockResolvedValue({
      data: {
        id: "dataset-1",
        workspace_id: "workspace-1",
        name: "Customers",
        description: null,
        business_domain: null,
        catalog_tags: [],
        dataset_type: "tabular",
        storage_layer: "silver",
        schema_definition: { type: "object" },
        classification: "internal",
        status: "ready",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    });
    mockApi.datasetVersions.mockResolvedValue([]);
    mockApi.datasetLineage.mockResolvedValue({
      nodes: [{ id: "dataset-1", type: "dataset", label: "Customers" }],
      edges: [],
      truncated: false,
    });
    mockApi.fieldClassifications.mockResolvedValue([
      {
        field_name: "customer_email",
        classification: null,
        suggested_classification: "restricted",
        suggestion_reason: "Field name matches a personal-data identifier.",
        reviewed: false,
        reviewed_at: null,
      },
    ]);
    mockApi.updateFieldClassification.mockResolvedValue({
      field_name: "customer_email",
      classification: "restricted",
      suggested_classification: "restricted",
      reviewed: true,
      reviewed_at: "2026-01-01T00:00:00Z",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <DatasetDetailsPage workspaceSlug="analytics" datasetId="dataset-1" />
      </QueryClientProvider>,
    );

    const classification = await screen.findByRole("combobox", {
      name: "Classification for customer_email",
    });
    fireEvent.change(classification, { target: { value: "restricted" } });

    await waitFor(() =>
      expect(mockApi.updateFieldClassification).toHaveBeenCalledWith(
        "workspace-1",
        "dataset-1",
        "customer_email",
        "restricted",
      ),
    );
  });
});
