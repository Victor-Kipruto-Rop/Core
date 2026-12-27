import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IndexingJobList,
  needsJobPolling,
  useRefreshAfterIndexing,
} from "./indexing-state";
import type { IndexedDocument, IndexingJob } from "@/lib/api/client";

const retry = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ api: { retryKnowledgeBaseJob: retry } }));
function job(status: string, error_type: string | null = null): IndexingJob {
  return {
    id: "j1",
    document_id: "d1",
    status,
    processed_chunks: 0,
    total_chunks: 0,
    error_type,
  };
}
const documentRow: IndexedDocument = {
  id: "d1",
  storage_object_id: "o1",
  status: "pending",
  version: 0,
  chunk_count: 0,
  owner_user_id: "u1",
  can_manage_access: true,
};
function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}
afterEach(() => {
  cleanup();
  retry.mockReset();
});
describe("indexing recovery", () => {
  it("does not poll a broker-blocked or terminal job but polls active dispatch", () => {
    expect(needsJobPolling(job("pending", "queue_unavailable"))).toBe(false);
    expect(needsJobPolling(job("partially_completed"))).toBe(false);
    expect(needsJobPolling(job("pending"))).toBe(true);
  });
  it("retries one visible manageable job and refreshes workspace-scoped data", async () => {
    retry.mockResolvedValue({ job_id: "j1", status: "pending" });
    const client = makeClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    render(
      <QueryClientProvider client={client}>
        <IndexingJobList
          id="ws"
          kb="kb"
          jobs={[job("pending", "queue_unavailable")]}
          documents={[documentRow]}
          canUpdate
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/Request saved/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry job" }));
    await waitFor(() => expect(retry).toHaveBeenCalledWith("ws", "kb", "j1"));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ["knowledge-jobs", "ws", "kb"],
      }),
    );
  });
  it("does not show retry for pending healthy jobs, unauthorized documents or readers", () => {
    const client = makeClient();
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <IndexingJobList
          id="ws"
          kb="kb"
          jobs={[job("pending")]}
          documents={[documentRow]}
          canUpdate
        />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByRole("button", { name: "Retry job" }),
    ).not.toBeInTheDocument();
    rerender(
      <QueryClientProvider client={client}>
        <IndexingJobList
          id="ws"
          kb="kb"
          jobs={[job("failed")]}
          documents={[documentRow]}
          canUpdate={false}
        />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByRole("button", { name: "Retry job" }),
    ).not.toBeInTheDocument();
  });
  it("refreshes scoped documents, chunks and vector stats when a job finishes", async () => {
    const client = makeClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    function Watch({ status }: { status: string }) {
      useRefreshAfterIndexing("ws", "kb", [job(status)]);
      return null;
    }
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <Watch status="indexing" />
      </QueryClientProvider>,
    );
    expect(invalidate).not.toHaveBeenCalled();
    rerender(
      <QueryClientProvider client={client}>
        <Watch status="completed" />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ["knowledge-index-stats", "ws", "kb"],
      }),
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["knowledge-document-chunks", "ws", "kb"],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["knowledge-documents", "ws", "kb"],
    });
  });
});
