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
  glossaryTerms: vi.fn(),
  datasets: vi.fn(),
  createGlossaryTerm: vi.fn(),
  updateGlossaryTerm: vi.fn(),
  deleteGlossaryTerm: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-1", name: "Analytics", slug: "analytics" },
    permissions: new Set(["datasets.read", "datasets.update"]),
  }),
}));

import { GlossaryPage } from "./glossary-page";

function renderGlossary() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <GlossaryPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("business glossary", () => {
  it("creates a workspace glossary term with a schema-field link", async () => {
    mockApi.glossaryTerms.mockResolvedValue({
      data: [],
      pagination: { page: 1, page_size: 25, total_items: 0, total_pages: 0 },
    });
    mockApi.datasets.mockResolvedValue({
      data: [
        {
          id: "dataset-1",
          name: "Customers",
          schema_definition: {
            properties: { customer_email: { type: "string" } },
          },
        },
      ],
      pagination: { page: 1, page_size: 100, total_items: 1, total_pages: 1 },
    });
    mockApi.createGlossaryTerm.mockResolvedValue({
      id: "term-1",
      term: "Customer email",
    });

    renderGlossary();
    fireEvent.change(await screen.findByLabelText("Term"), {
      target: { value: "Customer email" },
    });
    fireEvent.change(screen.getByLabelText("Definition"), {
      target: { value: "The address used to contact a customer." },
    });
    fireEvent.change(screen.getByLabelText("Linked dataset (optional)"), {
      target: { value: "dataset-1" },
    });
    fireEvent.change(screen.getByLabelText(/Schema field \(optional\)/), {
      target: { value: "customer_email" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add term" }));

    await waitFor(() =>
      expect(mockApi.createGlossaryTerm).toHaveBeenCalledWith("workspace-1", {
        term: "Customer email",
        definition: "The address used to contact a customer.",
        dataset_id: "dataset-1",
        field_name: "customer_email",
      }),
    );
  });
});
