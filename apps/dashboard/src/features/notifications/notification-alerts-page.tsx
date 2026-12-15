"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import Link from "next/link";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import {
  api,
  type NotificationAlert,
  type NotificationAlertStatus,
} from "@/lib/api/client";
import { formatRelativeDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { useWorkspaceScope } from "@/features/workspaces/hooks";
import "./notifications.css";

export function NotificationAlertsPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const workspaceId = workspace?.id ?? "";
  const canManage = permissions.has("notifications.manage");
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<NotificationAlertStatus | "">("");
  const alerts = useQuery({
    queryKey: ["notification-alerts", workspaceId, status],
    queryFn: ({ signal }) =>
      api.notificationAlerts(workspaceId, status || undefined, signal),
    enabled: Boolean(workspace && accessQuery.data),
    refetchInterval: 30_000,
  });
  const members = useQuery({
    queryKey: ["workspace-members", workspaceId],
    queryFn: ({ signal }) => api.workspaceMembers(workspaceId, signal),
    enabled: Boolean(workspace && canManage),
  });
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ["notification-alerts", workspaceId],
    });
  const acknowledge = useMutation({
    mutationFn: (alert: NotificationAlert) =>
      api.acknowledgeNotificationAlert(workspaceId, alert.id),
    onSuccess: () => {
      void refresh();
      notify.success("Alert acknowledged.");
    },
    onError: () => notify.error("Alert could not be acknowledged."),
  });
  const assign = useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string | null }) =>
      api.assignNotificationAlert(workspaceId, id, userId),
    onSuccess: () => {
      void refresh();
      notify.success("Alert assignment saved.");
    },
    onError: () => notify.error("Alert assignment could not be saved."),
  });
  const silence = useMutation({
    mutationFn: (alert: NotificationAlert) =>
      api.silenceNotificationAlert(
        workspaceId,
        alert.id,
        alert.silenced_until && new Date(alert.silenced_until) > new Date()
          ? null
          : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      ),
    onSuccess: () => {
      void refresh();
      notify.success("Alert silence updated.");
    },
    onError: () => notify.error("Alert silence could not be updated."),
  });
  if (workspaceQuery.isPending) return <LoadingState label="Opening alerts" />;
  if (workspaceQuery.isError)
    return (
      <ErrorState
        error={workspaceQuery.error}
        onRetry={() => void workspaceQuery.refetch()}
      />
    );
  if (!workspace) return <AccessDenied />;
  if (accessQuery.isPending)
    return <LoadingState label="Checking alert access" />;
  if (accessQuery.isError)
    return (
      <ErrorState
        error={accessQuery.error}
        onRetry={() => void accessQuery.refetch()}
      />
    );
  if (!permissions.has("workspace.read")) return <AccessDenied />;
  const base = `/w/${encodeURIComponent(workspaceSlug)}`;
  return (
    <Page className="notifications-page">
      <PageHeader
        title="Notification alerts"
        description="Workspace alert state and history from evaluated rules."
        actions={
          <Link
            className="button button-secondary"
            href={`${base}/notification-alert-rules`}
          >
            Manage rules
          </Link>
        }
      />
      <nav className="notification-tabs" aria-label="Notification management">
        <Link href={`${base}/notifications`}>Inbox</Link>
        <Link aria-current="page" href={`${base}/notification-alerts`}>
          Alerts
        </Link>
        <Link href={`${base}/notification-alert-rules`}>Rules</Link>
        <Link href={`${base}/notification-escalation-policies`}>
          Escalation
        </Link>
      </nav>
      <label className="notification-filter-label">
        Status{" "}
        <select
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as NotificationAlertStatus | "")
          }
        >
          <option value="">All</option>
          <option value="pending">Pending</option>
          <option value="firing">Firing</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>
      </label>
      {alerts.isPending ? (
        <LoadingState label="Loading alerts" />
      ) : alerts.isError ? (
        <ErrorState
          error={alerts.error}
          onRetry={() => void alerts.refetch()}
        />
      ) : alerts.data.items.length === 0 ? (
        <EmptyState
          title="No alerts"
          description="No alert matches this status."
        />
      ) : (
        <div className="notifications-list">
          {alerts.data.items.map((alert) => (
            <article
              className="notification-row notification-alert-row"
              key={alert.id}
            >
              <span
                className={`notification-severity severity-${alert.severity}`}
              >
                {alert.severity}
              </span>
              <div className="notification-content">
                <h2>{alert.alert_name}</h2>
                <p>{alert.summary}</p>
                <small>
                  {alert.status} · {alert.source} ·{" "}
                  {formatRelativeDate(alert.last_seen_at)}
                </small>
                <details>
                  <summary>Details</summary>
                  <p>
                    {alert.description || "No further details were supplied."}
                  </p>
                  <p>Observed value: {alert.value ?? "Unavailable"}</p>
                  <p>Escalation level: {alert.escalation_level}</p>
                  <p>Started: {new Date(alert.started_at).toLocaleString()}</p>
                  {alert.resolved_at && (
                    <p>
                      Resolved: {new Date(alert.resolved_at).toLocaleString()}
                    </p>
                  )}
                </details>
              </div>
              {canManage && (
                <div className="notification-row-actions">
                  {alert.status === "firing" && (
                    <button
                      type="button"
                      disabled={acknowledge.isPending}
                      onClick={() => acknowledge.mutate(alert)}
                    >
                      Acknowledge
                    </button>
                  )}
                  {alert.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={silence.isPending}
                      onClick={() => silence.mutate(alert)}
                    >
                      {alert.silenced_until &&
                      new Date(alert.silenced_until) > new Date()
                        ? "End silence"
                        : "Silence for one hour"}
                    </button>
                  )}
                  {members.data && (
                    <label>
                      Assign to{" "}
                      <select
                        aria-label={`Assign ${alert.alert_name}`}
                        value={alert.assigned_to ?? ""}
                        disabled={assign.isPending}
                        onChange={(event) =>
                          assign.mutate({
                            id: alert.id,
                            userId: event.target.value || null,
                          })
                        }
                      >
                        <option value="">Unassigned</option>
                        {members.data
                          .filter((member) => member.status === "active")
                          .map((member) => (
                            <option key={member.user_id} value={member.user_id}>
                              {member.display_name || member.email}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </Page>
  );
}
