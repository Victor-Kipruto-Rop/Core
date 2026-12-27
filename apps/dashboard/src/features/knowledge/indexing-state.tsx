"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ErrorState } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type IndexedDocument, type IndexingJob } from "@/lib/api/client";

const terminal = new Set([
  "completed",
  "failed",
  "cancelled",
  "partially_completed",
]);
export function needsJobPolling(job: IndexingJob) {
  return !terminal.has(job.status) && job.error_type !== "queue_unavailable";
}
export async function refreshIndexing(
  client: ReturnType<typeof useQueryClient>,
  id: string | undefined,
  kb: string,
  includeJobs = true,
) {
  if (!id || !kb) return;
  const keys = [
    "knowledge-documents",
    "knowledge-document-chunks",
    "knowledge-index-stats",
    "knowledge-usage",
  ];
  if (includeJobs) keys.push("knowledge-jobs");
  await Promise.all(
    keys.map((key) => client.invalidateQueries({ queryKey: [key, id, kb] })),
  );
}
export function useRefreshAfterIndexing(
  id: string | undefined,
  kb: string,
  jobs: IndexingJob[] | undefined,
) {
  const client = useQueryClient();
  const last = useRef<{ scope: string; status: Map<string, string> } | null>(
    null,
  );
  useEffect(() => {
    if (!jobs || !id || !kb) return;
    const scope = `${id}:${kb}`;
    const previous = last.current?.scope === scope ? last.current.status : null;
    last.current = {
      scope,
      status: new Map(jobs.map((job) => [job.id, job.status])),
    };
    if (
      previous &&
      jobs.some(
        (job) =>
          terminal.has(job.status) && previous.get(job.id) !== job.status,
      )
    ) {
      void refreshIndexing(client, id, kb, false);
    }
  }, [client, id, kb, jobs]);
}
export function IndexingJobList({
  id,
  kb,
  jobs,
  documents,
  canUpdate,
}: {
  id: string;
  kb: string;
  jobs: IndexingJob[];
  documents: IndexedDocument[];
  canUpdate: boolean;
}) {
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: (job: string) => api.retryKnowledgeBaseJob(id, kb, job),
    onSettled: () => refreshIndexing(client, id, kb),
  });
  const manageable = new Set(
    documents
      .filter((document) => document.can_manage_access)
      .map((document) => document.id),
  );
  return (
    <>
      {retry.isError && <ErrorState error={retry.error} />}
      <ul className="index-jobs" aria-label="Indexing job results">
        {jobs.map((job) => {
          const interrupted =
            job.status === "pending" && job.error_type === "queue_unavailable";
          const allowRetry =
            canUpdate &&
            manageable.has(job.document_id) &&
            (job.status === "failed" || interrupted);
          return (
            <li key={job.id}>
              <div>
                <StatusBadge
                  status={interrupted ? "waiting for queue" : job.status}
                />
                <p>
                  {job.processed_chunks.toLocaleString()} /{" "}
                  {job.total_chunks.toLocaleString()} chunks
                </p>
                {interrupted ? (
                  <p>
                    Request saved. Retry this job when the queue is available.
                  </p>
                ) : job.error_type ? (
                  <p>{job.error_type.replaceAll("_", " ")}</p>
                ) : null}
              </div>
              <div>
                <span>Job</span>
                <code>{job.id}</code>
                <span>Document</span>
                <code>{job.document_id}</code>
              </div>
              {allowRetry && (
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={retry.isPending}
                  onClick={() => retry.mutate(job.id)}
                >
                  Retry job
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
