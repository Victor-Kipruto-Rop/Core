"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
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
  type NotificationEscalationLevel,
  type NotificationEscalationPolicy,
  type NotificationEscalationPolicyInput,
} from "@/lib/api/client";
import { notify } from "@/lib/notifications";
import { useWorkspaceScope } from "@/features/workspaces/hooks";
import "./notifications.css";

const newLevel = (): NotificationEscalationLevel => ({
  delay_seconds: 60,
  recipient_user_ids: [],
  channel_ids: [],
});
const newPolicy = (): NotificationEscalationPolicyInput => ({
  name: "",
  levels: [newLevel()],
  repeat_interval_seconds: 3600,
  timezone: "UTC",
  quiet_hours_start: null,
  quiet_hours_end: null,
  enabled: true,
});

export function NotificationEscalationPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const workspaceId = workspace?.id ?? "";
  const canManage = permissions.has("notifications.manage");
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] =
    useState<NotificationEscalationPolicyInput>(newPolicy);
  const policies = useQuery({
    queryKey: ["notification-escalation-policies", workspaceId],
    queryFn: ({ signal }) =>
      api.notificationEscalationPolicies(workspaceId, signal),
    enabled: Boolean(workspace && accessQuery.data),
  });
  const members = useQuery({
    queryKey: ["workspace-members", workspaceId],
    queryFn: ({ signal }) => api.workspaceMembers(workspaceId, signal),
    enabled: Boolean(workspace && canManage),
  });
  const channels = useQuery({
    queryKey: ["notification-channels", workspaceId],
    queryFn: ({ signal }) => api.notificationChannels(workspaceId, signal),
    enabled: Boolean(workspace && canManage),
  });
  const save = useMutation({
    mutationFn: () =>
      editingId
        ? api.updateNotificationEscalationPolicy(workspaceId, editingId, form)
        : api.createNotificationEscalationPolicy(workspaceId, form),
    onSuccess: async () => {
      setDrawerOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["notification-escalation-policies", workspaceId],
      });
      notify.success("Escalation policy saved.");
    },
    onError: () =>
      notify.error(
        "Escalation policy could not be saved. Check targets and timing.",
      ),
  });
  const edit = (policy?: NotificationEscalationPolicy) => {
    setEditingId(policy?.id ?? null);
    setForm(
      policy
        ? {
            name: policy.name,
            levels: policy.levels.map((level) => ({
              ...level,
              recipient_user_ids: [...level.recipient_user_ids],
              channel_ids: [...level.channel_ids],
            })),
            repeat_interval_seconds: policy.repeat_interval_seconds,
            timezone: policy.timezone,
            quiet_hours_start: policy.quiet_hours_start,
            quiet_hours_end: policy.quiet_hours_end,
            enabled: policy.enabled,
          }
        : newPolicy(),
    );
    setDrawerOpen(true);
  };
  const change = <K extends keyof NotificationEscalationPolicyInput>(
    key: K,
    value: NotificationEscalationPolicyInput[K],
  ) => setForm((previous) => ({ ...previous, [key]: value }));
  const changeLevel = (index: number, value: NotificationEscalationLevel) =>
    setForm((previous) => ({
      ...previous,
      levels: previous.levels.map((level, position) =>
        position === index ? value : level,
      ),
    }));
  const toggle = (values: string[], id: string) =>
    values.includes(id)
      ? values.filter((value) => value !== id)
      : [...values, id];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (
      form.levels.some(
        (level) =>
          !level.recipient_user_ids.length || !level.channel_ids.length,
      )
    ) {
      notify.error(
        "Select at least one active recipient and channel for every level.",
      );
      return;
    }
    save.mutate();
  };
  if (workspaceQuery.isPending)
    return <LoadingState label="Opening escalation policies" />;
  if (workspaceQuery.isError)
    return (
      <ErrorState
        error={workspaceQuery.error}
        onRetry={() => void workspaceQuery.refetch()}
      />
    );
  if (!workspace) return <AccessDenied />;
  if (accessQuery.isPending)
    return <LoadingState label="Checking escalation access" />;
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
        title="Escalation policies"
        description="Route unacknowledged firing alerts to active members and enabled channels."
        actions={
          canManage ? (
            <button
              className="button button-primary"
              type="button"
              onClick={() => edit()}
            >
              Create policy
            </button>
          ) : undefined
        }
      />
      <nav className="notification-tabs" aria-label="Notification management">
        <Link href={`${base}/notifications`}>Inbox</Link>
        <Link href={`${base}/notification-alerts`}>Alerts</Link>
        <Link href={`${base}/notification-alert-rules`}>Rules</Link>
        <Link
          aria-current="page"
          href={`${base}/notification-escalation-policies`}
        >
          Escalation
        </Link>
      </nav>
      {policies.isPending ? (
        <LoadingState label="Loading escalation policies" />
      ) : policies.isError ? (
        <ErrorState
          error={policies.error}
          onRetry={() => void policies.refetch()}
        />
      ) : policies.data.length === 0 ? (
        <EmptyState
          title="No escalation policies"
          description="Create a policy to route unacknowledged alerts."
        />
      ) : (
        <div className="notifications-list">
          {policies.data.map((policy) => (
            <article
              className="notification-row notification-policy-row"
              key={policy.id}
            >
              <span className="notification-severity">
                {policy.enabled ? "Active" : "Paused"}
              </span>
              <div className="notification-content">
                <h2>{policy.name}</h2>
                <p>
                  {policy.levels.length} level
                  {policy.levels.length === 1 ? "" : "s"} · repeats every{" "}
                  {Math.round(policy.repeat_interval_seconds / 60)} minutes
                </p>
                <small>
                  {policy.timezone}
                  {policy.quiet_hours_start && policy.quiet_hours_end
                    ? ` · quiet ${policy.quiet_hours_start}–${policy.quiet_hours_end}`
                    : ""}
                </small>
              </div>
              {canManage && (
                <div className="notification-row-actions">
                  <button type="button" onClick={() => edit(policy)}>
                    Edit
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="notification-drawer-overlay" />
          <Dialog.Content className="notification-drawer">
            <Dialog.Title>
              {editingId
                ? "Edit escalation policy"
                : "Create escalation policy"}
            </Dialog.Title>
            <Dialog.Description>
              Each level runs after its delay while an alert remains firing and
              unacknowledged.
            </Dialog.Description>
            <form className="notification-drawer-form" onSubmit={submit}>
              <label>
                Name
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.name}
                  onChange={(event) => change("name", event.target.value)}
                />
              </label>
              <label>
                Repeat interval (seconds)
                <input
                  type="number"
                  min={300}
                  max={86400}
                  required
                  value={form.repeat_interval_seconds}
                  onChange={(event) =>
                    change(
                      "repeat_interval_seconds",
                      Number(event.target.value),
                    )
                  }
                />
              </label>
              <label>
                Time zone
                <input
                  required
                  value={form.timezone}
                  onChange={(event) => change("timezone", event.target.value)}
                />
              </label>
              <div className="notification-drawer-grid">
                <label>
                  Quiet hours start
                  <input
                    type="time"
                    value={form.quiet_hours_start ?? ""}
                    onChange={(event) =>
                      change("quiet_hours_start", event.target.value || null)
                    }
                  />
                </label>
                <label>
                  Quiet hours end
                  <input
                    type="time"
                    value={form.quiet_hours_end ?? ""}
                    onChange={(event) =>
                      change("quiet_hours_end", event.target.value || null)
                    }
                  />
                </label>
              </div>
              {form.levels.map((level, index) => (
                <fieldset className="notification-level" key={index}>
                  <legend>Level {index + 1}</legend>
                  <label>
                    Delay after firing (seconds)
                    <input
                      type="number"
                      min={60}
                      max={86400}
                      required
                      value={level.delay_seconds}
                      onChange={(event) =>
                        changeLevel(index, {
                          ...level,
                          delay_seconds: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <div className="notification-targets">
                    <fieldset>
                      <legend>Recipients</legend>
                      {members.isError && (
                        <p role="alert">
                          Members are unavailable. Retry from workspace
                          settings.
                        </p>
                      )}
                      {members.data
                        ?.filter((member) => member.status === "active")
                        .map((member) => (
                          <label key={member.user_id}>
                            <input
                              type="checkbox"
                              checked={level.recipient_user_ids.includes(
                                member.user_id,
                              )}
                              onChange={() =>
                                changeLevel(index, {
                                  ...level,
                                  recipient_user_ids: toggle(
                                    level.recipient_user_ids,
                                    member.user_id,
                                  ),
                                })
                              }
                            />{" "}
                            {member.display_name || member.email}
                          </label>
                        ))}
                    </fieldset>
                    <fieldset>
                      <legend>Channels</legend>
                      {channels.isError && (
                        <p role="alert">
                          Channels are unavailable. Retry from workspace
                          settings.
                        </p>
                      )}
                      {channels.data
                        ?.filter((channel) => channel.enabled)
                        .map((channel) => (
                          <label key={channel.id}>
                            <input
                              type="checkbox"
                              checked={level.channel_ids.includes(channel.id)}
                              onChange={() =>
                                changeLevel(index, {
                                  ...level,
                                  channel_ids: toggle(
                                    level.channel_ids,
                                    channel.id,
                                  ),
                                })
                              }
                            />{" "}
                            {channel.name} ({channel.channel_type})
                          </label>
                        ))}
                    </fieldset>
                  </div>
                  {form.levels.length > 1 && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        change(
                          "levels",
                          form.levels.filter(
                            (_, position) => position !== index,
                          ),
                        )
                      }
                    >
                      Remove level
                    </button>
                  )}
                </fieldset>
              ))}
              {form.levels.length < 5 && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() =>
                    change("levels", [
                      ...form.levels,
                      {
                        ...newLevel(),
                        delay_seconds:
                          form.levels[form.levels.length - 1].delay_seconds +
                          60,
                      },
                    ])
                  }
                >
                  Add level
                </button>
              )}
              <label className="notification-checkbox">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => change("enabled", event.target.checked)}
                />{" "}
                Active
              </label>
              <div className="notification-drawer-actions">
                <Dialog.Close asChild>
                  <button type="button" className="button button-secondary">
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={
                    save.isPending || members.isPending || channels.isPending
                  }
                >
                  Save policy
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Page>
  );
}
