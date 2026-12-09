"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { api } from "@/lib/api/client";
import { formatRelativeDate } from "@/lib/format";
import "./notifications.css";

export function NotificationBell({
  workspaceId,
  workspaceSlug,
}: {
  workspaceId: string;
  workspaceSlug: string;
}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!workspaceId || typeof EventSource === "undefined") return;
    const stream = new EventSource(
      `/api/backend/workspaces/${encodeURIComponent(workspaceId)}/notifications/stream`,
    );
    const refresh = () => {
      void queryClient.invalidateQueries({
        queryKey: ["notifications", workspaceId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["notification-count", workspaceId],
      });
    };
    stream.addEventListener("refresh", refresh);
    return () => {
      stream.removeEventListener("refresh", refresh);
      stream.close();
    };
  }, [queryClient, workspaceId]);
  const count = useQuery({
    queryKey: ["notification-count", workspaceId],
    queryFn: ({ signal }) => api.notificationUnreadCount(workspaceId, signal),
  });
  const recent = useQuery({
    queryKey: ["notifications", workspaceId, "bell"],
    queryFn: ({ signal }) =>
      api.notifications(workspaceId, { limit: 5, unread: true, signal }),
  });
  const path = `/w/${encodeURIComponent(workspaceSlug)}/notifications`;
  const unreadCount = count.data?.count ?? 0;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="icon-button notification-bell-trigger"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
      >
        <Bell aria-hidden="true" size={18} />
        {unreadCount > 0 && (
          <span className="notification-bell-count" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="dropdown-content notification-bell-menu"
          align="end"
          sideOffset={8}
        >
          <DropdownMenu.Label className="notification-bell-heading">
            Notifications{" "}
            <span>
              {count.isError ? "Count unavailable" : `${unreadCount} unread`}
            </span>
          </DropdownMenu.Label>
          {recent.isPending && (
            <p className="notification-bell-message">Loading notifications…</p>
          )}
          {recent.isError && (
            <p className="notification-bell-message" role="alert">
              Notifications are unavailable.{" "}
              <button type="button" onClick={() => void recent.refetch()}>
                Retry
              </button>
            </p>
          )}
          {recent.data?.items.length === 0 && (
            <p className="notification-bell-message">You’re all caught up.</p>
          )}
          {recent.data?.items.map((item) => (
            <DropdownMenu.Item asChild key={item.id}>
              <Link className="notification-bell-item" href={path}>
                <strong>{item.title}</strong>
                <span>{item.body}</span>
                <small>{formatRelativeDate(item.created_at)}</small>
              </Link>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="dropdown-separator" />
          <DropdownMenu.Item asChild>
            <Link className="notification-bell-view" href={path}>
              View all notifications
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
