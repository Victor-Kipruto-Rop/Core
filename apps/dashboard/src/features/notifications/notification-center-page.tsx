"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, CheckCheck, RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import {
  api,
  type NotificationItem,
  type NotificationSeverity,
} from "@/lib/api/client";
import { formatRelativeDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { useWorkspaceScope } from "@/features/workspaces/hooks";
import { workspaceNotificationPath } from "./workspace-notification-path";
import "./notifications.css";

const pageSize = 20;

export function NotificationCenterPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState<NotificationSeverity | "">("");
  const [category, setCategory] = useState("");
  const [unread, setUnread] = useState(false);
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(0);
  const [confirmReadAll, setConfirmReadAll] = useState(false);
  const workspaceId = workspace?.id ?? "";
  const canRead = Boolean(
    workspace && accessQuery.isSuccess && permissions.has("workspace.read"),
  );
  const count = useQuery({
    queryKey: ["notification-count", workspaceId],
    queryFn: ({ signal }) => api.notificationUnreadCount(workspaceId, signal),
    enabled: canRead,
  });
  const query = useQuery({
    queryKey: [
      "notifications",
      workspaceId,
      search,
      severity,
      category,
      unread,
      archived,
      page,
    ],
    queryFn: ({ signal }) =>
      api.notifications(workspaceId, {
        search: search || undefined,
        severity: severity || undefined,
        category: category || undefined,
        unread,
        archived,
        offset: page * pageSize,
        limit: pageSize,
        signal,
      }),
    enabled: canRead,
  });
  useEffect(() => {
    if (!query.isSuccess || query.isFetching) return;
    const lastPage = Math.max(0, Math.ceil(query.data.total / pageSize) - 1);
    if (page > lastPage) setPage(lastPage);
  }, [page, query.isFetching, query.isSuccess, query.data]);
  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["notifications", workspaceId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["notification-count", workspaceId],
    });
  };
  const action = useMutation({
    mutationFn: async ({
      item,
      operation,
    }: {
      item: NotificationItem;
      operation: "read" | "unread" | "archive";
    }) => {
      if (operation === "read")
        return api.markNotificationRead(workspaceId, item.id);
      if (operation === "unread")
        return api.markNotificationUnread(workspaceId, item.id);
      return api.archiveNotification(workspaceId, item.id);
    },
    onSuccess: refresh,
    onError: () => notify.error("Notification could not be updated."),
  });
  const readAll = useMutation({
    mutationFn: () => api.markAllNotificationsRead(workspaceId),
    onSuccess: async ({ updated }) => {
      setConfirmReadAll(false);
      notify.success(
        updated === 0
          ? "No unread inbox items remained."
          : `${updated} ${updated === 1 ? "notification" : "notifications"} marked as read.`,
      );
      await refresh();
    },
    onError: () => notify.error("Notifications could not be updated."),
  });
  if (workspaceQuery.isPending)
    return <LoadingState label="Opening notifications" />;
  if (workspaceQuery.isError)
    return (
      <ErrorState
        error={workspaceQuery.error}
        onRetry={() => void workspaceQuery.refetch()}
      />
    );
  if (!workspace) return <AccessDenied />;
  if (accessQuery.isPending)
    return <LoadingState label="Checking notification access" />;
  if (accessQuery.isError)
    return (
      <ErrorState
        error={accessQuery.error}
        onRetry={() => void accessQuery.refetch()}
      />
    );
  if (!permissions.has("workspace.read")) return <AccessDenied />;
  const result = query.data;
  const visibleItems =
    result?.items.filter((item) => item.workspace_id === workspaceId) ?? [];
  const lastPage = result
    ? Math.max(0, Math.ceil(result.total / pageSize) - 1)
    : 0;
  return (
    <Page className="notifications-page">
      <PageHeader
        title="Notifications"
        description="Your personal inbox for this workspace. Read and archive actions affect only your copy."
        actions={
          <div className="notifications-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={() => void refresh()}
            >
              <RotateCw aria-hidden="true" size={16} /> Refresh
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={
                !count.isSuccess ||
                !count.data.count ||
                readAll.isPending ||
                action.isPending
              }
              onClick={() => setConfirmReadAll(true)}
            >
              <CheckCheck aria-hidden="true" size={16} /> Mark all read
            </button>
          </div>
        }
      />
      <p className="notification-inbox-count" role="status">
        {count.isError
          ? "Unread count unavailable"
          : !count.data
            ? "Loading unread count"
            : `${count.data.count} unread in the active inbox`}
      </p>
      {confirmReadAll && (
        <section
          className="notification-bulk-confirm"
          aria-label="Confirm mark all read"
        >
          <p>
            Mark every unread item in your active inbox as read, including items
            outside the current filters. Archived items are unchanged.
          </p>
          <div className="notifications-actions">
            <button
              type="button"
              disabled={readAll.isPending}
              onClick={() => readAll.mutate()}
            >
              {readAll.isPending ? "Updating…" : "Confirm mark all read"}
            </button>
            <button
              type="button"
              disabled={readAll.isPending}
              onClick={() => setConfirmReadAll(false)}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      <nav className="notification-tabs" aria-label="Notification management">
        <Link
          aria-current="page"
          href={`/w/${encodeURIComponent(workspaceSlug)}/notifications`}
        >
          Inbox
        </Link>
        <Link
          href={`/w/${encodeURIComponent(workspaceSlug)}/notification-alerts`}
        >
          Alerts
        </Link>
        <Link
          href={`/w/${encodeURIComponent(workspaceSlug)}/notification-alert-rules`}
        >
          Rules
        </Link>
        <Link
          href={`/w/${encodeURIComponent(workspaceSlug)}/notification-escalation-policies`}
        >
          Escalation
        </Link>
      </nav>
      <div className="notifications-filters">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(searchInput.trim());
            setPage(0);
          }}
        >
          <label htmlFor="notification-search">Search notifications</label>
          <div>
            <input
              id="notification-search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              maxLength={100}
            />
            <button type="submit">Search</button>
          </div>
        </form>
        <label>
          Severity
          <select
            value={severity}
            onChange={(event) => {
              setSeverity(event.target.value as NotificationSeverity | "");
              setPage(0);
            }}
          >
            <option value="">All</option>
            <option value="informational">Informational</option>
            <option value="warning">Warning</option>
            <option value="error">Error</option>
            <option value="critical">Critical</option>
          </select>
        </label>
        <label>
          Category
          <select
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(0);
            }}
          >
            <option value="">All</option>
            <option value="workspace">Workspace</option>
            <option value="pipeline">Pipeline</option>
            <option value="security">Security</option>
            <option value="data_source">Data sources</option>
            <option value="ingestion">Ingestion</option>
            <option value="processing">Processing</option>
            <option value="quality">Data quality</option>
            <option value="catalog">Catalog</option>
            <option value="storage">Storage</option>
            <option value="monitoring">Monitoring</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={unread}
            onChange={(event) => {
              setUnread(event.target.checked);
              setPage(0);
            }}
          />{" "}
          Unread only
        </label>
        <label>
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => {
              setArchived(event.target.checked);
              setPage(0);
            }}
          />{" "}
          Archived
        </label>
      </div>
      {query.isPending || (query.isSuccess && page > lastPage) ? (
        <LoadingState label="Loading notifications" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="No notifications"
          description="There are no notifications matching these filters."
        />
      ) : (
        <div className="notifications-list">
          {visibleItems.map((item) => {
            const path = workspaceNotificationPath(
              workspaceSlug,
              item.resource_path,
            );
            return (
              <article
                className={`notification-row ${item.read_at ? "" : "notification-unread"}`}
                key={item.id}
              >
                <span
                  className={`notification-severity severity-${item.severity}`}
                >
                  {item.severity}
                </span>
                <div className="notification-content">
                  <h2>{item.title}</h2>
                  <p>{item.body}</p>
                  <small>
                    {formatRelativeDate(item.created_at)} · {item.category}
                  </small>
                  {path && (
                    <Link
                      href={path}
                      onClick={() => {
                        if (!item.read_at)
                          action.mutate({ item, operation: "read" });
                      }}
                    >
                      View resource
                    </Link>
                  )}
                </div>
                <div className="notification-row-actions">
                  <button
                    type="button"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate({
                        item,
                        operation: item.read_at ? "unread" : "read",
                      })
                    }
                  >
                    {item.read_at ? "Mark unread" : "Mark read"}
                  </button>
                  {!item.archived_at && (
                    <button
                      type="button"
                      disabled={action.isPending}
                      onClick={() =>
                        action.mutate({ item, operation: "archive" })
                      }
                    >
                      <Archive aria-hidden="true" size={14} /> Archive
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {result && result.total > pageSize && (
        <nav
          className="notifications-pagination"
          aria-label="Notification pages"
        >
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {page + 1} of {Math.ceil(result.total / pageSize)}
          </span>
          <button
            type="button"
            disabled={(page + 1) * pageSize >= result.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </Page>
  );
}
