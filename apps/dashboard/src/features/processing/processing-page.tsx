"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, ListChecks, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { DataTable } from "@/components/ui/data-table";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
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

import "../datasets/dataset-inventory.css";
import "./quality-console.css";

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
  const [recordsText, setRecordsText] = useState("[]");
  const [operationsText, setOperationsText] = useState("[]");
  const [rulesText, setRulesText] = useState("[]");
  const loadSample = () => {
    setRecordsText(
      JSON.stringify(
        [
          { email: "valid@example.com", age: 25 },
          { email: "bad-email", age: -4 },
        ],
        null,
        2,
      ),
    );
    setOperationsText(
      JSON.stringify([{ op: "cast", column: "age", to: "integer" }], null, 2),
    );
    setRulesText(
      JSON.stringify(
        [
          { column: "email", rule: "email" },
          { column: "age", rule: "min", value: 0 },
        ],
        null,
        2,
      ),
    );
    setValidationError(null);
  };
  const [validationError, setValidationError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || name.trim().length < 2) return;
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
      if (!records.length || records.length > 100000) {
        throw new Error("Provide 1 to 100,000 input records.");
      }
      if (operations.length > 100 || rules.length > 100) {
        throw new Error("Use no more than 100 operations and 100 rules.");
      }
      if (
        [records, operations, rules].some((list) =>
          list.some(
            (item) =>
              typeof item !== "object" || item === null || Array.isArray(item),
          ),
        )
      ) {
        throw new Error(
          "Each record, operation, and rule must be a JSON object.",
        );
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
      <aside className="quality-form-guide">
        <p>
          Results are saved to this workspace. Reusing a dataset name can add a
          version to that dataset.
        </p>
        <button
          className="button button-secondary button-small"
          onClick={loadSample}
          disabled={pending}
          type="button"
        >
          Load synthetic sample
        </button>
      </aside>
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
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      </Page>
    );
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking data quality access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <QualityConsole
      key={workspace.id}
      workspace={workspace}
      canCreate={permissions.has("datasets.create")}
    />
  );
}

function QualityConsole({
  workspace,
  canCreate,
}: {
  workspace: NonNullable<ReturnType<typeof useWorkspaceScope>["workspace"]>;
  canCreate: boolean;
}) {
  const workspaceSlug = workspace.slug;
  const base = `/w/${encodeURIComponent(workspaceSlug)}`;
  const opener = useRef<HTMLButtonElement | null>(null);
  const formOpener = useRef<HTMLButtonElement | null>(null);
  const formFocus = (event: Event) => {
    if (formOpener.current?.isConnected) {
      event.preventDefault();
      formOpener.current.focus();
    }
  };
  const quarantineFocus = (event: Event) => {
    const target = opener.current ?? formOpener.current;
    if (target?.isConnected) {
      event.preventDefault();
      target.focus();
    }
  };
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRun, setSelectedRun] = useState<ProcessingRun | null>(null);
  const selectedRunId = selectedRun?.id ?? null;
  const runsQuery = useQuery({
    queryKey: queryKeys.processingRuns(workspace?.id ?? workspaceSlug, page),
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.processingRuns(workspace.id, { page, signal });
    },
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
      opener.current = formOpener.current;
      setSelectedRun(run);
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
            onClick={(event) => {
              opener.current = event.currentTarget;
              setSelectedRun(row.original);
            }}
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

  return (
    <Page className="quality-console">
      <header className="dataset-inventory-hero quality-hero">
        <div>
          <p className="dataset-kicker">
            <ListChecks size={16} aria-hidden="true" /> Data management
          </p>
          <h1>Data quality</h1>
          <p>
            Validate JSON records, transform accepted rows and review what
            failed. Select a past run to see its quarantine without exposing
            record payloads in the list.
          </p>
          <div className="dataset-hero-actions">
            {canCreate && (
              <button
                ref={formOpener}
                className="button button-primary"
                onClick={() => {
                  createMutation.reset();
                  setDrawerOpen(true);
                }}
                type="button"
              >
                <Plus size={16} aria-hidden="true" /> New processing run
              </button>
            )}
            <Link href={`${base}/datasets`}>
              Open datasets <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Recorded runs</span>
          <strong>
            {!runsQuery.isError && runsQuery.data
              ? runsQuery.data.pagination.total_items.toLocaleString()
              : "—"}
          </strong>
          <small>
            {runsQuery.isError ? "Count unavailable" : "Current workspace"}
          </small>
        </aside>
      </header>
      <section className="dataset-panel" aria-labelledby="quality-history">
        <header className="dataset-toolbar">
          <div>
            <h2 id="quality-history">Validation history</h2>
            <p>
              Inspect input outcomes and select a run to review failed records.
            </p>
          </div>
        </header>
        <div className="dataset-results">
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
            />
          ) : (
            <DataTable
              columns={columns}
              data={runsQuery.data.data}
              searchPlaceholder="Search runs on this page"
              serverPagination={{
                page,
                pageSize: runsQuery.data.pagination.page_size,
                totalItems: runsQuery.data.pagination.total_items,
                totalPages: runsQuery.data.pagination.total_pages,
                onPageChange: setPage,
              }}
            />
          )}
        </div>
      </section>
      {canCreate && (
        <Drawer
          open={drawerOpen}
          onOpenChange={(open) => {
            if (!createMutation.isPending) setDrawerOpen(open);
          }}
          onCloseAutoFocus={formFocus}
          title="Create processing run"
          description="Provide JSON input, transformations, and quality rules."
        >
          {createMutation.isError && (
            <ErrorState error={createMutation.error} />
          )}
          <ProcessingRunForm
            pending={createMutation.isPending}
            onCancel={() => setDrawerOpen(false)}
            onSubmit={(payload) => createMutation.mutate(payload)}
          />
        </Drawer>
      )}
      <Drawer
        open={selectedRunId !== null}
        onCloseAutoFocus={quarantineFocus}
        onOpenChange={(open) => {
          if (!open) setSelectedRun(null);
        }}
        title="Quarantine details"
        description="Records that failed one or more quality rules."
      >
        {selectedRun && (
          <section
            className="quality-run-context"
            aria-label="Selected run results"
          >
            <h3>{selectedRun.name}</h3>
            <p>
              {formatCount(selectedRun.valid_record_count)} accepted ·{" "}
              {formatCount(selectedRun.quarantine_record_count)} quarantined
            </p>
            {selectedRun.dataset_id && (
              <Link
                className="table-link"
                href={`${base}/datasets/${encodeURIComponent(selectedRun.dataset_id)}`}
              >
                Open output dataset{" "}
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            )}
          </section>
        )}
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
            description="Core did not return quarantined records for this run."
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
                <details className="quality-payload">
                  <summary>Show record payload</summary>
                  <pre className="code-block">
                    {JSON.stringify(record.record_payload, null, 2)}
                  </pre>
                </details>
              </article>
            ))}
          </div>
        )}
      </Drawer>
    </Page>
  );
}
