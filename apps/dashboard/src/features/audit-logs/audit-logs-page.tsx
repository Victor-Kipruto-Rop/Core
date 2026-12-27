"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type AuditLog, type AuditLogFilters } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./audit-logs.css";

export function AuditLogsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLog>();
  const [draft, setDraft] = useState<AuditLogFilters>({});
  const [filters, setFilters] = useState<AuditLogFilters>({});
  const allowed = Boolean(
    workspace && accessQuery.isSuccess && permissions.has("audit_logs.read"),
  );
  const auditQuery = useQuery({
    queryKey: [
      ...queryKeys.auditLogs(workspace?.id ?? workspaceSlug, page),
      filters,
    ],
    queryFn: ({ signal }) =>
      api.auditLogs(workspace!.id, page, signal, filters),
    enabled: allowed,
  });
  if (workspaceQuery.isError || accessQuery.isError) {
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
  }
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking audit access" />
      </Page>
    );
  if (!allowed)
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
        title="Audit logs"
        description="Search recorded workspace events. The audit view is read-only and does not expose actors’ identities or raw event metadata."
        actions={
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void auditQuery.refetch()}
            disabled={auditQuery.isFetching}
          >
            Refresh audit logs
          </button>
        }
      />
      <Section
        title="Find audit events"
        description="Exact filters apply to all recorded matching events, not just this page."
      >
        <form
          className="audit-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setSelected(undefined);
            setPage(1);
            setFilters({
              action: draft.action?.trim(),
              outcome: draft.outcome?.trim(),
              requestId: draft.requestId?.trim(),
            });
          }}
        >
          <label className="form-field">
            <span>Event action</span>
            <input
              maxLength={100}
              value={draft.action ?? ""}
              onChange={(event) =>
                setDraft({ ...draft, action: event.target.value })
              }
            />
          </label>
          <label className="form-field">
            <span>Outcome</span>
            <input
              maxLength={32}
              value={draft.outcome ?? ""}
              onChange={(event) =>
                setDraft({ ...draft, outcome: event.target.value })
              }
            />
          </label>
          <label className="form-field">
            <span>Request ID</span>
            <input
              maxLength={64}
              value={draft.requestId ?? ""}
              onChange={(event) =>
                setDraft({ ...draft, requestId: event.target.value })
              }
            />
          </label>
          <div>
            <button className="button button-primary" type="submit">
              Apply filters
            </button>{" "}
            <button
              className="button button-secondary"
              type="button"
              onClick={() => {
                setDraft({});
                setFilters({});
                setPage(1);
                setSelected(undefined);
              }}
            >
              Clear
            </button>
          </div>
        </form>
      </Section>
      {auditQuery.isPending ? (
        <LoadingState label="Loading audit events" />
      ) : auditQuery.isError ? (
        <ErrorState
          error={auditQuery.error}
          onRetry={() => void auditQuery.refetch()}
        />
      ) : (
        <Section title="Recorded events">
          <p className="audit-results-total" role="status">
            Matching events:{" "}
            {auditQuery.data.pagination.total_items.toLocaleString()}
          </p>
          {!auditQuery.data.data.length ? (
            <EmptyState
              title="No matching audit events"
              description="Try different filters or return to the first page."
            />
          ) : (
            <ul className="audit-results" aria-label="Workspace audit events">
              {auditQuery.data.data.map((row) => (
                <li key={row.id}>
                  <div>
                    <button
                      className="table-link table-event-button"
                      onClick={() => setSelected(row)}
                      type="button"
                    >
                      {row.action}
                    </button>
                    <p>
                      {row.actor_type} · {row.resource_type}
                    </p>
                  </div>
                  <StatusBadge status={row.outcome} />
                  <time dateTime={row.created_at}>
                    {formatDate(row.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || auditQuery.data.pagination.total_pages > 1) && (
            <nav className="audit-pagination" aria-label="Audit event pages">
              <button
                className="button button-secondary"
                type="button"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {auditQuery.data.pagination.total_pages || 1}
              </span>
              <button
                className="button button-secondary"
                type="button"
                disabled={page >= auditQuery.data.pagination.total_pages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </Section>
      )}
      <Drawer
        title="Audit event"
        description="Sanitized event details."
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        {selected && (
          <dl className="detail-list">
            <div>
              <dt>Action</dt>
              <dd>{selected.action}</dd>
            </div>
            <div>
              <dt>Actor type</dt>
              <dd>{selected.actor_type}</dd>
            </div>
            <div>
              <dt>Resource</dt>
              <dd>{selected.resource_type}</dd>
            </div>
            <div>
              <dt>Resource identifier</dt>
              <dd className="mono">{selected.resource_id}</dd>
            </div>
            <div>
              <dt>Outcome</dt>
              <dd>
                <StatusBadge status={selected.outcome} />
              </dd>
            </div>
            <div>
              <dt>Timestamp</dt>
              <dd>{formatDate(selected.created_at)}</dd>
            </div>
            <div>
              <dt>Request ID</dt>
              <dd className="mono">{selected.request_id ?? "Not recorded"}</dd>
            </div>
          </dl>
        )}
      </Drawer>
    </Page>
  );
}
