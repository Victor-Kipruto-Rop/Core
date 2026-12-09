"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { DataTable } from "@/components/ui/data-table";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type ProcessingRun,
  type ProcessingRunCreatePayload,
  type QuarantineRecord,
} from "@/lib/api/client";
import { formatCount, formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function ProcessingRunForm({
  pending,
  onCancel,
  onSubmit,
}: {
  pending: boolean;
  onCancel: () => void;
  onSubmit: (payload: ProcessingRunCreatePayload) => void;
}) {
  const [name, setName] = useState("");
  const [recordsText, setRecordsText] = useState(
    '[{"email":"valid@example.com","age":25},{"email":"bad-email","age":-4}]',
  );
  const [operationsText, setOperationsText] = useState(
    '[{"op":"cast","column":"age","to":"integer"}]',
  );
  const [rulesText, setRulesText] = useState(
    '[{"column":"email","rule":"email"},{"column":"age","rule":"min","value":0}]',
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const records = JSON.parse(recordsText) as unknown;
      const operations = JSON.parse(operationsText) as unknown;
      const rules = JSON.parse(rulesText) as unknown;
      if (
        !Array.isArray(records) ||
        !Array.isArray(operations) ||
        !Array.isArray(rules)
      ) {
        throw new Error("Records, operations, and rules must be JSON arrays.");
      }
      setValidationError(null);
      onSubmit({
        name: name.trim(),
        records: records as Record<string, unknown>[],
        operations: operations as Record<string, unknown>[],
        rules: rules as Record<string, unknown>[],
      });
    } catch (error) {
      setValidationError(
        error instanceof Error ? error.message : "The JSON payload is invalid.",
      );
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label className="form-field">
        <span>Run and dataset name</span>
        <input
          aria-label="Run and dataset name"
          maxLength={255}
          minLength={2}
          onChange={(event) => setName(event.target.value)}
          value={name}
        />
      </label>
      <label className="form-field">
        <span>Input records JSON</span>
        <textarea
          aria-label="Input records JSON"
          className="code-input"
          rows={6}
          onChange={(event) => setRecordsText(event.target.value)}
          value={recordsText}
        />
      </label>
      <label className="form-field">
        <span>Transform operations JSON</span>
        <textarea
          aria-label="Transform operations JSON"
          className="code-input"
          rows={4}
          onChange={(event) => setOperationsText(event.target.value)}
          value={operationsText}
        />
      </label>
      <label className="form-field">
        <span>Quality rules JSON</span>
        <textarea
          aria-label="Quality rules JSON"
          className="code-input"
          rows={4}
          onChange={(event) => setRulesText(event.target.value)}
          value={rulesText}
        />
      </label>
      {validationError && (
        <div className="inline-alert error-alert" role="alert">
          {validationError}
        </div>
      )}
      <div className="dialog-actions">
        <button
          className="button button-secondary"
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={pending || name.trim().length < 2}
          type="submit"
        >
          {pending ? "Processing…" : "Run processing"}
        </button>
      </div>
    </form>
  );
}

export function ProcessingPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const runsQuery = useQuery({
    queryKey: queryKeys.processingRuns(workspace?.id ?? workspaceSlug, page),
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.processingRuns(workspace.id, { page, signal });
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const quarantineQuery = useQuery({
    queryKey: queryKeys.processingQuarantine(
      workspace?.id ?? "",
      selectedRunId ?? "",
    ),
    queryFn: ({ signal }) => {
      if (!workspace || !selectedRunId) {
        throw new Error("Processing run not found");
      }
      return api.processingQuarantine(workspace.id, selectedRunId, signal);
    },
    enabled: Boolean(workspace && selectedRunId),
  });
  const createMutation = useMutation({
    mutationFn: (payload: ProcessingRunCreatePayload) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createProcessingRun(workspace.id, payload);
    },
    onSuccess: async (run) => {
      notify.success(
        `${formatCount(run.valid_record_count)} valid records and ${formatCount(run.quarantine_record_count)} quarantined.`,
      );
      setDrawerOpen(false);
      setSelectedRunId(run.id);
      if (workspace) {
        await queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "processing-runs"],
        });
        await queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "datasets"],
        });
      }
    },
    onError: (error) => notify.fromError(error),
  });
  const columns = useMemo<ColumnDef<ProcessingRun, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Run",
        cell: ({ row }) => (
          <button
            className="table-link"
            onClick={() => setSelectedRunId(row.original.id)}
            type="button"
          >
            {row.original.name}
          </button>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "valid_record_count",
        header: "Valid",
        cell: ({ row }) => formatCount(row.original.valid_record_count),
      },
      {
        accessorKey: "quarantine_record_count",
        header: "Quarantined",
        cell: ({ row }) => formatCount(row.original.quarantine_record_count),
      },
      {
        accessorKey: "output_checksum",
        header: "Checksum",
        cell: ({ row }) => (
          <span className="mono">
            {row.original.output_checksum
              ? row.original.output_checksum.slice(0, 12)
              : "N/A"}
          </span>
        ),
      },
      {
        accessorKey: "created_at",
        header: "Created",
        cell: ({ row }) => formatDate(row.original.created_at),
      },
    ],
    [],
  );

  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );

  return (
    <Page>
      <PageHeader
        title="Processing"
        description="Run typed transformations and quality checks; invalid rows remain quarantined."
        actions={
          permissions.has("datasets.create") ? (
            <button
              className="button button-primary"
              onClick={() => setDrawerOpen(true)}
              type="button"
            >
              <Plus size={16} /> New processing run
            </button>
          ) : undefined
        }
      />
      {runsQuery.isPending ? (
        <LoadingState label="Loading processing runs" />
      ) : runsQuery.isError ? (
        <ErrorState
          error={runsQuery.error}
          onRetry={() => void runsQuery.refetch()}
        />
      ) : runsQuery.data.data.length === 0 ? (
        <EmptyState
          title="No processing runs"
          description="Create a run to transform records and isolate quality failures."
          action={
            permissions.has("datasets.create") ? (
              <button
                className="button button-primary"
                onClick={() => setDrawerOpen(true)}
                type="button"
              >
                <Plus size={16} /> Create processing run
              </button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={runsQuery.data.data}
          searchPlaceholder="Search processing runs"
          serverPagination={{
            page,
            pageSize: runsQuery.data.pagination.page_size,
            totalItems: runsQuery.data.pagination.total_items,
            totalPages: runsQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
        />
      )}
      <Drawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        title="Create processing run"
        description="Provide JSON input, transformations, and quality rules."
      >
        <ProcessingRunForm
          pending={createMutation.isPending}
          onCancel={() => setDrawerOpen(false)}
          onSubmit={(payload) => createMutation.mutate(payload)}
        />
      </Drawer>
      <Drawer
        open={selectedRunId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedRunId(null);
        }}
        title="Quarantine details"
        description="Records that failed one or more quality rules."
      >
        {quarantineQuery.isPending ? (
          <LoadingState label="Loading quarantined records" />
        ) : quarantineQuery.isError ? (
          <ErrorState
            error={quarantineQuery.error}
            onRetry={() => void quarantineQuery.refetch()}
          />
        ) : quarantineQuery.data.length === 0 ? (
          <EmptyState
            title="No quarantined records"
            description="Every record in this run passed the configured quality rules."
          />
        ) : (
          <div className="detail-stack">
            {quarantineQuery.data.map((record: QuarantineRecord) => (
              <article className="detail-card" key={record.id}>
                <div className="detail-card-header">
                  <strong>Record {record.source_record_index + 1}</strong>
                  <StatusBadge status="quarantined" />
                </div>
                <p>
                  <strong>Failed rules:</strong>{" "}
                  {record.failed_rules.join(", ")}
                </p>
                <pre className="code-block">
                  {JSON.stringify(record.record_payload, null, 2)}
                </pre>
              </article>
            ))}
          </div>
        )}
      </Drawer>
    </Page>
  );
}
