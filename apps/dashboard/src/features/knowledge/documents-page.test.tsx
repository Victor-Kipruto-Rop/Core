import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "./documents-page";

const f = vi.hoisted(() => ({
  permissions: ["datasets.read"],
  list: vi.fn(),
  documents: vi.fn(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "w", slug: "analytics" },
    workspaceQuery: { isPending: false },
    accessQuery: { isPending: false },
    permissions: new Set(f.permissions),
  }),
}));
vi.mock("@/lib/api/client", () => ({
  api: { knowledgeBases: f.list, knowledgeBaseDocuments: f.documents },
}));
function show() {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={c}>
      <DocumentsPage workspaceSlug="analytics" />
    </QueryClientProvider>,
  );
}
describe("documents inventory", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.resetAllMocks();
    f.permissions = ["datasets.read"];
    f.list.mockResolvedValue({
      items: [
        { id: "k1", name: "Manuals" },
        { id: "k2", name: "Reports" },
      ],
      limit: 25,
      offset: 0,
      total: 2,
    });
    f.documents.mockImplementation(async (_, kb) => ({
      items:
        kb === "k1"
          ? [
              {
                id: "d1",
                storage_object_id: "o1",
                status: "indexed",
                version: 2,
                chunk_count: 5,
              },
            ]
          : [],
    }));
  });
  it("loads documents only for the selected base and clears local filters when it changes", async () => {
    show();
    await screen.findByRole("option", { name: "Manuals" });
    expect(f.documents).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Knowledge base" }), {
      target: { value: "k1" },
    });
    expect(await screen.findByText("d1")).toBeVisible();
    expect(f.documents).toHaveBeenCalledWith(
      "w",
      "k1",
      expect.any(AbortSignal),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Filter visible documents" }),
      { target: { value: "failed" } },
    );
    expect(screen.getByText("No matching documents")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Knowledge base" }), {
      target: { value: "k2" },
    });
    expect(await screen.findByText("No documents returned")).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: "Filter visible documents" }),
    ).toHaveValue("");
  });
  it("does not read knowledge choices or document metadata without workspace access", () => {
    f.permissions = [];
    show();
    expect(f.list).not.toHaveBeenCalled();
    expect(f.documents).not.toHaveBeenCalled();
  });
});
