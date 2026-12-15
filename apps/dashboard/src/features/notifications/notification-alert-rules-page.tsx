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
  type NotificationAlertRule,
  type NotificationAlertRuleInput,
} from "@/lib/api/client";
import { formatRelativeDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { useWorkspaceScope } from "@/features/workspaces/hooks";
import "./notifications.css";

const emptyRule: NotificationAlertRuleInput = {
  name: "",
  description: null,
  metric_key: "pipeline.failed_1h",
  operator: "gte",
  threshold: 1,
  severity: "warning",
  evaluation_interval_seconds: 60,
  pending_seconds: 0,
  escalation_policy_id: null,
  enabled: true,
};

function RuleHistory({
  workspaceId,
  ruleId,
}: {
  workspaceId: string;
  ruleId: string;
}) {
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["notification-rule-history", workspaceId, ruleId],
    queryFn: ({ signal }) =>
      api.notificationAlertRuleEvaluations(workspaceId, ruleId, signal),
    enabled: open,
  });
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Evaluation history</summary>
      {history.isPending ? (
        <p>Loading history…</p>
      ) : history.isError ? (
        <p role="alert">
          History is unavailable.{" "}
          <button type="button" onClick={() => void history.refetch()}>
            Retry
          </button>
        </p>
      ) : history.data.items.length === 0 ? (
        <p>No evaluations yet.</p>
      ) : (
        <ul>
          {history.data.items.map((item) => (
            <li key={item.id}>
              {new Date(item.evaluated_at).toLocaleString()} · {item.status} ·{" "}
              {item.observed_value ?? "Unavailable"} ·{" "}
              {item.condition_met === null
                ? "Unknown"
                : item.condition_met
                  ? "Threshold met"
                  : "Below threshold"}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function NotificationAlertRulesPage({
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
  const [form, setForm] = useState<NotificationAlertRuleInput>(emptyRule);
  const rules = useQuery({
    queryKey: ["notification-alert-rules", workspaceId],
    queryFn: ({ signal }) => api.notificationAlertRules(workspaceId, signal),
    enabled: Boolean(workspace && accessQuery.data),
  });
  const metrics = useQuery({
    queryKey: ["notification-alert-metrics", workspaceId],
    queryFn: ({ signal }) => api.notificationAlertMetrics(workspaceId, signal),
    enabled: Boolean(workspace && accessQuery.data),
  });
  const policies = useQuery({
    queryKey: ["notification-escalation-policies", workspaceId],
    queryFn: ({ signal }) =>
      api.notificationEscalationPolicies(workspaceId, signal),
    enabled: Boolean(workspace && accessQuery.data),
  });
  const save = useMutation({
    mutationFn: () =>
      editingId
        ? api.updateNotificationAlertRule(workspaceId, editingId, form)
        : api.createNotificationAlertRule(workspaceId, form),
    onSuccess: async () => {
      setDrawerOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["notification-alert-rules", workspaceId],
      });
      notify.success("Alert rule saved.");
    },
    onError: () =>
      notify.error(
        "Alert rule could not be saved. Check its name and settings.",
      ),
  });
  const preview = useMutation({
    mutationFn: (ruleId: string) =>
      api.testNotificationAlertRule(workspaceId, ruleId),
    onSuccess: (result) =>
      notify.info(
        `Observed ${result.observed_value}; threshold ${result.condition_met ? "met" : "not met"}. Preview did not change alert state.`,
      ),
    onError: () => notify.error("Rule preview is unavailable."),
  });
  const edit = (rule?: NotificationAlertRule) => {
    setEditingId(rule?.id ?? null);
    setForm(
      rule
        ? {
            name: rule.name,
            description: rule.description,
            metric_key: rule.metric_key,
            operator: rule.operator,
            threshold: rule.threshold,
            severity: rule.severity,
            evaluation_interval_seconds: rule.evaluation_interval_seconds,
            pending_seconds: rule.pending_seconds,
            escalation_policy_id: rule.escalation_policy_id,
            enabled: rule.enabled,
          }
        : { ...emptyRule },
    );
    setDrawerOpen(true);
  };
  const change = <K extends keyof NotificationAlertRuleInput>(
    key: K,
    value: NotificationAlertRuleInput[K],
  ) => setForm((previous) => ({ ...previous, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  if (workspaceQuery.isPending)
    return <LoadingState label="Opening alert rules" />;
  if (workspaceQuery.isError)
    return (
      <ErrorState
        error={workspaceQuery.error}
        onRetry={() => void workspaceQuery.refetch()}
      />
    );
  if (!workspace) return <AccessDenied />;
  if (accessQuery.isPending)
    return <LoadingState label="Checking alert rule access" />;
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
        title="Alert rules"
        description="Evaluate workspace activity every 15–3,600 seconds."
        actions={
          canManage ? (
            <button
              className="button button-primary"
              type="button"
              onClick={() => edit()}
            >
              Create rule
            </button>
          ) : undefined
        }
      />
      <nav className="notification-tabs" aria-label="Notification management">
        <Link href={`${base}/notifications`}>Inbox</Link>
        <Link href={`${base}/notification-alerts`}>Alerts</Link>
        <Link aria-current="page" href={`${base}/notification-alert-rules`}>
          Rules
        </Link>
        <Link href={`${base}/notification-escalation-policies`}>
          Escalation
        </Link>
      </nav>
      {rules.isPending ? (
        <LoadingState label="Loading alert rules" />
      ) : rules.isError ? (
        <ErrorState error={rules.error} onRetry={() => void rules.refetch()} />
      ) : rules.data.length === 0 ? (
        <EmptyState
          title="No alert rules"
          description="Create a rule to monitor failed workspace operations."
        />
      ) : (
        <div className="notifications-list">
          {rules.data.map((rule) => (
            <article
              className="notification-row notification-rule-row"
              key={rule.id}
            >
              <span
                className={`notification-severity severity-${rule.severity}`}
              >
                {rule.severity}
              </span>
              <div className="notification-content">
                <h2>{rule.name}</h2>
                <p>
                  {rule.metric_key} {rule.operator} {rule.threshold}
                </p>
                <small>
                  {rule.enabled ? "Active" : "Paused"} · next evaluation{" "}
                  {formatRelativeDate(rule.next_evaluation_at)}
                </small>
                <RuleHistory workspaceId={workspaceId} ruleId={rule.id} />
              </div>
              {canManage && (
                <div className="notification-row-actions">
                  <button
                    type="button"
                    disabled={preview.isPending}
                    onClick={() => preview.mutate(rule.id)}
                  >
                    Test
                  </button>
                  <button type="button" onClick={() => edit(rule)}>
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
              {editingId ? "Edit alert rule" : "Create alert rule"}
            </Dialog.Title>
            <Dialog.Description>
              Rules evaluate workspace records only. A preview does not change
              alert state.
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
                Description
                <input
                  maxLength={500}
                  value={form.description ?? ""}
                  onChange={(event) =>
                    change("description", event.target.value || null)
                  }
                />
              </label>
              <label>
                Workspace metric
                <select
                  value={form.metric_key}
                  onChange={(event) => change("metric_key", event.target.value)}
                >
                  {metrics.data?.map((metric) => (
                    <option key={metric.key} value={metric.key}>
                      {metric.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="notification-drawer-grid">
                <label>
                  Condition
                  <select
                    value={form.operator}
                    onChange={(event) =>
                      change(
                        "operator",
                        event.target
                          .value as NotificationAlertRuleInput["operator"],
                      )
                    }
                  >
                    <option value="gte">At least</option>
                    <option value="gt">Greater than</option>
                    <option value="lte">At most</option>
                    <option value="lt">Less than</option>
                    <option value="eq">Equals</option>
                  </select>
                </label>
                <label>
                  Threshold
                  <input
                    type="number"
                    step="any"
                    required
                    value={form.threshold}
                    onChange={(event) =>
                      change("threshold", Number(event.target.value))
                    }
                  />
                </label>
              </div>
              <div className="notification-drawer-grid">
                <label>
                  Severity
                  <select
                    value={form.severity}
                    onChange={(event) =>
                      change(
                        "severity",
                        event.target
                          .value as NotificationAlertRuleInput["severity"],
                      )
                    }
                  >
                    <option value="informational">Informational</option>
                    <option value="warning">Warning</option>
                    <option value="error">Error</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
                <label>
                  Evaluate every (seconds)
                  <input
                    type="number"
                    min={15}
                    max={3600}
                    required
                    value={form.evaluation_interval_seconds}
                    onChange={(event) =>
                      change(
                        "evaluation_interval_seconds",
                        Number(event.target.value),
                      )
                    }
                  />
                </label>
              </div>
              <label>
                Pending period (seconds)
                <input
                  type="number"
                  min={0}
                  max={86400}
                  required
                  value={form.pending_seconds}
                  onChange={(event) =>
                    change("pending_seconds", Number(event.target.value))
                  }
                />
              </label>
              <label>
                Escalation policy
                <select
                  value={form.escalation_policy_id ?? ""}
                  onChange={(event) =>
                    change("escalation_policy_id", event.target.value || null)
                  }
                >
                  <option value="">None</option>
                  {policies.data
                    ?.filter((policy) => policy.enabled)
                    .map((policy) => (
                      <option key={policy.id} value={policy.id}>
                        {policy.name}
                      </option>
                    ))}
                </select>
              </label>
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
                  disabled={save.isPending || metrics.isPending}
                >
                  Save rule
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Page>
  );
}
