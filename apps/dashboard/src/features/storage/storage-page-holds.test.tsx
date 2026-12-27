import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockApi, mockRouter } = vi.hoisted(() => ({
  mockApi: {
    storageConnections: vi.fn().mockResolvedValue([
      {
        id: "connection-id",
        workspace_id: "workspace-id",
        name: "Test bucket",
        provider: "minio",
        endpoint: "http://minio:9000",
        region: "us-east-1",
        bucket: "test-bucket",
        base_prefix: "",
        credential_id: null,
        status: "configured",
        health_status: "healthy",
        last_tested_at: "2026-12-08T00:00:00Z",
        read_enabled: true,
        write_enabled: true,
        is_default: true,
        configuration_version: 1,
      },
    ]),
    storageOverview: vi.fn().mockResolvedValue({
      used_bytes: 12,
      reserved_bytes: 0,
      available_bytes: 1000,
      quota_bytes: 1000,
      object_count: 1,
      connection_count: 0,
    }),
    storageObjects: vi.fn().mockResolvedValue({
      data: [
        {
          id: "object-id",
          connection_id: "connection-id",
          object_key: "workspaces/workspace-id/documents/file.txt",
          storage_layer: "documents",
          content_type: "text/plain",
          byte_size: 12,
          checksum_sha256: "a".repeat(64),
          status: "committed",
          created_at: "2026-12-08T00:00:00Z",
        },
      ],
      pagination: { page: 1, page_size: 25, total_items: 1, total_pages: 1 },
    }),
    storageHolds: vi.fn().mockResolvedValue([]),
    placeStorageHold: vi.fn().mockResolvedValue({
      id: "hold-id",
      object_id: "object-id",
      status: "active",
      reason: "Preserve for review",
      created_at: "2026-12-08T00:00:00Z",
      release_reason: null,
      released_at: null,
    }),
    uploadStorageObject: vi.fn().mockResolvedValue({
      id: "uploaded-object-id",
      object_key: "workspaces/workspace-id/documents/sample.txt",
      checksum_sha256: "b".repeat(64),
      byte_size: 7,
    }),
  },
  mockRouter: {
    push: vi.fn(),
    replace: vi.fn(),
  },
}));

vi.mock("@/lib/api/client", () => ({ api: mockApi }));
vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../workspaces/hooks", () => ({
  useWorkspaceScope: () => ({
    workspace: { id: "workspace-id", name: "Workspace", slug: "workspace" },
    workspaceQuery: { isPending: false, isError: false },
    accessQuery: { isPending: false, isError: false },
    permissions: new Set([
      "storage.connections.read",
      "storage.connections.manage",
      "storage.holds.manage",
    ]),
  }),
}));

import { StoragePage } from "./storage-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("storage holds", () => {
  it("submits a reason for a selected object through the API", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StoragePage workspaceSlug="workspace" />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "Manage holds" },
        { timeout: 10_000 },
      ),
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Reason for new hold" }),
      {
        target: { value: "Preserve for review" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Place hold" }));

    await waitFor(
      () =>
        expect(mockApi.placeStorageHold).toHaveBeenCalledWith(
          "workspace-id",
          "object-id",
          "Preserve for review",
        ),
      { timeout: 10_000 },
    );
  }, 15_000);
});

describe("storage file uploads", () => {
  it("offers a route to add a connection when none are writable", async () => {
    mockApi.storageConnections.mockResolvedValueOnce([]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StoragePage workspaceSlug="workspace" />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Upload a file" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Add connection" }),
    );

    expect(
      await screen.findByRole("dialog", { name: "Add storage connection" }),
    ).toBeInTheDocument();
  });

  it("opens the upload form from the page header", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StoragePage workspaceSlug="workspace" />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Upload a file" }),
    );

    expect(
      await screen.findByRole("dialog", { name: "Upload a file" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Storage connection" }),
    ).toHaveDisplayValue("Choose a connection");
    expect(screen.getByLabelText("File")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Upload a file" }),
    ).not.toBeInTheDocument();
  });

  it("uploads a selected file and closes the dialog after success", async () => {
    vi.stubGlobal("crypto", {
      randomUUID: () => "storage-upload-test-id",
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <StoragePage workspaceSlug="workspace" />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Upload a file" }),
    );
    const connectionSelect = await screen.findByRole("combobox", {
      name: "Storage connection",
    });
    fireEvent.change(connectionSelect, { target: { value: "connection-id" } });
    const fileInput = screen.getByLabelText("File") as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: {
        files: [new File(["example"], "sample.txt", { type: "text/plain" })],
      },
    });
    const uploadButton = screen.getByRole("button", { name: "Upload file" });
    expect(connectionSelect).toHaveValue("connection-id");
    expect(fileInput.files?.[0]?.name).toBe("sample.txt");
    expect(uploadButton).toBeEnabled();
    const uploadForm = uploadButton.closest("form");
    expect(uploadForm).not.toBeNull();
    if (uploadForm) fireEvent.submit(uploadForm);

    await waitFor(() =>
      expect(mockApi.uploadStorageObject).toHaveBeenCalledWith(
        "workspace-id",
        expect.objectContaining({
          connection_id: "connection-id",
          layer: "documents",
          filename: "sample.txt",
          content_type: "text/plain",
          content_base64: "ZXhhbXBsZQ==",
          idempotency_key: expect.any(String),
        }),
        expect.any(AbortSignal),
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Upload a file" }),
      ).not.toBeInTheDocument(),
    );
  }, 15_000);
});
