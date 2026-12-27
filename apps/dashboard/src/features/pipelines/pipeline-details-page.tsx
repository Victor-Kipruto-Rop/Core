"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CheckCircle,
  Copy,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Workflow,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type PipelineSchedule,
  type PipelineVersionComparison,
  type PipelineValidation,
} from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

const LivePipelineBuilder = dynamic(
  () =>
    import("./live-pipeline-builder").then(
      (module) => module.LivePipelineBuilder,
    ),
  {
    ssr: false,
    loading: () => <LoadingState label="Loading visual builder" />,
  },
);

const versionSchema = z.object({
  definition: z
    .string()
    .min(2)
    .refine((value) => {
      try {
        const parsed: unknown = JSON.parse(value);
        return (
          typeof parsed === "object" &&
          parsed !== null &&
          !Array.isArray(parsed)
        );
      } catch {
        return false;
      }
    }, "Definition must be a valid JSON object."),
  change_description: z.string().max(1000).optional(),
});

type VersionValues = z.infer<typeof versionSchema>;

function VersionForm({
  pending,
  onCancel,
  onSubmit,
}: {
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: VersionValues) => void;
}) {
  const form = useForm<VersionValues>({
    resolver: zodResolver(versionSchema),
    defaultValues: {
      definition:
        '{\n  "schema_version": 1,\n  "nodes": [\n    { "id": "start", "type": "control.start", "config": {} },\n    { "id": "end", "type": "control.end", "config": {} }\n  ],\n  "edges": [{ "source": "start", "target": "end" }]\n}',
      change_description: "",
    },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <label className="form-field">
        <span>
          Definition (JSON) <b aria-hidden="true">*</b>
        </span>
        <textarea
          className="code-input"
          rows={12}
          spellCheck={false}
          {...form.register("definition")}
        />
        {form.formState.errors.definition && (
          <small role="alert">{form.formState.errors.definition.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Change description</span>
        <textarea rows={3} {...form.register("change_description")} />
      </label>
      <div className="form-actions">
        <button
          className="button button-secondary"
          disabled={pending}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving…" : "Create version"}
        </button>
      </div>
    </form>
  );
}

function ScheduleHistory({
  workspaceId,
  pipelineId,
  schedule,
}: {
  workspaceId: string;
  pipelineId: string;
  schedule: PipelineSchedule;
}) {
  const [open, setOpen] = useState(false);
  const historyQuery = useQuery({
    queryKey: queryKeys.pipelineScheduleOccurrences(
      workspaceId,
      pipelineId,
      schedule.id,
    ),
    queryFn: ({ signal }) =>
      api.pipelineScheduleOccurrences(
        workspaceId,
        pipelineId,
        schedule.id,
        signal,
      ),
    enabled: open,
  });
  return (
    <details
      className="schedule-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Occurrence history</summary>
      {historyQuery.isPending ? (
        <LoadingState label="Loading schedule history" />
      ) : historyQuery.isError ? (
        <ErrorState
          error={historyQuery.error}
          onRetry={() => void historyQuery.refetch()}
        />
      ) : historyQuery.data.length === 0 ? (
        <EmptyState
          title="No occurrences yet"
          description="Scheduled runs are recorded here when due."
        />
      ) : (
        <div className="activity-list">
          {historyQuery.data.map((occurrence) => (
            <article className="activity-row" key={occurrence.id}>
              <div className="activity-main">
                <strong>{formatDate(occurrence.scheduled_for)}</strong>
                {occurrence.detail && <span>{occurrence.detail}</span>}
              </div>
              <StatusBadge status={occurrence.status} />
            </article>
          ))}
        </div>
      )}
    </details>
  );
}

export function PipelineDetailsPage({
  workspaceSlug,
  pipelineId,
}: {
  workspaceSlug: string;
  pipelineId: string;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [duplicateDrawerOpen, setDuplicateDrawerOpen] = useState(false);
  const [duplicateName, setDuplicateName] = useState("");
  const [duplicateDescription, setDuplicateDescription] = useState("");
  const [comparisonPair, setComparisonPair] = useState<{
    baseVersionId: string;
    targetVersionId: string;
  } | null>(null);
  const [validation, setValidation] = useState<PipelineValidation>();
  const [scheduleCron, setScheduleCron] = useState("*/5 * * * *");
  const [scheduleTimezone, setScheduleTimezone] = useState("UTC");
  const [scheduleMisfire, setScheduleMisfire] =
    useState<PipelineSchedule["misfire_policy"]>("skip");
  const [scheduleOverlap, setScheduleOverlap] =
    useState<PipelineSchedule["overlap_policy"]>("skip");
  const pipelineQuery = useQuery({
    queryKey: queryKeys.pipeline(workspace?.id ?? workspaceSlug, pipelineId),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.pipeline(workspace.id, pipelineId, signal)).data;
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const versionsQuery = useQuery({
    queryKey: queryKeys.pipelineVersions(
      workspace?.id ?? workspaceSlug,
      pipelineId,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineVersions(workspace.id, pipelineId, signal);
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const draftQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "pipelines",
      pipelineId,
      "draft",
    ],
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineDraft(workspace.id, pipelineId, signal);
    },
    enabled: Boolean(
      workspace && builderOpen && permissions.has("pipelines.update"),
    ),
  });
  const comparisonQuery = useQuery<PipelineVersionComparison>({
    queryKey: queryKeys.pipelineVersionComparison(
      workspace?.id ?? workspaceSlug,
      pipelineId,
      comparisonPair?.baseVersionId ?? "",
      comparisonPair?.targetVersionId ?? "",
    ),
    queryFn: async ({ signal }) => {
      if (!workspace || !comparisonPair) {
        throw new Error("Pipeline versions are unavailable for comparison");
      }
      return (
        await api.comparePipelineVersions(
          workspace.id,
          pipelineId,
          comparisonPair.baseVersionId,
          comparisonPair.targetVersionId,
          signal,
        )
      ).data;
    },
    enabled: Boolean(
      workspace && comparisonPair && permissions.has("pipelines.read"),
    ),
  });
  const schedulesQuery = useQuery({
    queryKey: queryKeys.pipelineSchedules(
      workspace?.id ?? workspaceSlug,
      pipelineId,
    ),
    queryFn: ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.pipelineSchedules(workspace.id, pipelineId, signal);
    },
    enabled: Boolean(workspace && permissions.has("pipelines.read")),
  });
  const createVersion = useMutation({
    mutationFn: (values: VersionValues) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createPipelineVersion(workspace.id, pipelineId, {
        definition: JSON.parse(values.definition) as Record<string, unknown>,
        change_description: values.change_description || null,
      });
    },
    onSuccess: async () => {
      notify.success("Pipeline version saved.");
      setDrawerOpen(false);
      setBuilderOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipelineVersions(workspace?.id ?? "", pipelineId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipeline(workspace?.id ?? "", pipelineId),
        }),
        queryClient.invalidateQueries({
          queryKey: [
            "workspace",
            workspace?.id ?? "",
            "pipelines",
            pipelineId,
            "draft",
          ],
        }),
      ]);
    },
    onError: (error) => notify.fromError(error),
  });
  const validateMutation = useMutation({
    mutationFn: async () => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.validatePipeline(workspace.id, pipelineId)).data;
    },
    onSuccess: (result) => {
      setValidation(result);
      if (result.valid) {
        notify.success("Pipeline validation passed.");
      } else {
        notify.error(
          `Pipeline validation found ${result.errors.length} error(s).`,
        );
      }
    },
    onError: (error) => notify.fromError(error),
  });
  const publishMutation = useMutation({
    mutationFn: async () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.publishPipeline(workspace.id, pipelineId);
    },
    onSuccess: async () => {
      notify.success("Pipeline version published.");
      setValidation(undefined);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipeline(workspace?.id ?? "", pipelineId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipelineVersions(workspace?.id ?? "", pipelineId),
        }),
      ]);
    },
    onError: (error) => notify.fromError(error),
  });
  const lifecycleMutation = useMutation({
    mutationFn: (action: "pause" | "resume" | "archive" | "restore") => {
      if (!workspace) throw new Error("Workspace not found");
      switch (action) {
        case "pause":
          return api.pausePipeline(workspace.id, pipelineId);
        case "resume":
          return api.resumePipeline(workspace.id, pipelineId);
        case "archive":
          return api.archivePipeline(workspace.id, pipelineId);
        case "restore":
          return api.restorePipeline(workspace.id, pipelineId);
      }
    },
    onSuccess: async (_result, action) => {
      notify.success(
        `Pipeline ${action === "restore" ? "restored" : `${action}d`}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipeline(workspace?.id ?? "", pipelineId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipelineSchedules(
            workspace?.id ?? "",
            pipelineId,
          ),
        }),
        queryClient.invalidateQueries({
          queryKey: ["workspace", workspace?.id ?? "", "pipelines"],
        }),
      ]);
    },
    onError: (error) => notify.fromError(error),
  });
  const duplicateMutation = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.duplicatePipeline(workspace.id, pipelineId, {
        name: duplicateName,
        description: duplicateDescription || null,
      });
    },
    onSuccess: async (result) => {
      notify.success("Pipeline duplicated as a draft.");
      setDuplicateDrawerOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id ?? "", "pipelines"],
      });
      window.location.assign(
        `/w/${encodeURIComponent(workspaceSlug)}/pipelines/${result.data.id}`,
      );
    },
    onError: (error) => notify.fromError(error),
  });
  const restoreVersionMutation = useMutation({
    mutationFn: (versionId: string) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.restorePipelineVersion(workspace.id, pipelineId, versionId);
    },
    onSuccess: async () => {
      notify.success("Previous version restored as a new draft.");
      setValidation(undefined);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipeline(workspace?.id ?? "", pipelineId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pipelineVersions(workspace?.id ?? "", pipelineId),
        }),
      ]);
    },
    onError: (error) => notify.fromError(error),
  });
  const runMutation = useMutation({
    mutationFn: async () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.runPipeline(
        workspace.id,
        pipelineId,
        { parameters: {} },
        crypto.randomUUID(),
      );
    },
    onSuccess: async (result) => {
      notify.success("Pipeline execution queued.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pipelineRuns(workspace?.id ?? ""),
      });
      window.location.assign(
        `/w/${encodeURIComponent(workspaceSlug)}/pipeline-runs/${result.data.id}`,
      );
    },
    onError: (error) => notify.fromError(error),
  });
  const createSchedule = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createPipelineSchedule(workspace.id, pipelineId, {
        cron_expression: scheduleCron,
        timezone: scheduleTimezone,
        enabled: true,
        misfire_policy: scheduleMisfire,
        overlap_policy: scheduleOverlap,
        max_catch_up: 5,
        execution_parameters: {},
      });
    },
    onSuccess: async () => {
      notify.success("Pipeline schedule created.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pipelineSchedules(workspace?.id ?? "", pipelineId),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const updateSchedule = useMutation({
    mutationFn: ({
      scheduleId,
      enabled,
    }: {
      scheduleId: string;
      enabled: boolean;
    }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.updatePipelineSchedule(workspace.id, pipelineId, scheduleId, {
        enabled,
      });
    },
    onSuccess: async () => {
      notify.success("Pipeline schedule updated.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pipelineSchedules(workspace?.id ?? "", pipelineId),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const submitSchedule = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createSchedule.mutate();
  };

  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("pipelines.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  if (pipelineQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading pipeline details" />
      </Page>
    );
  if (pipelineQuery.isError)
    return (
      <Page>
        <ErrorState
          error={pipelineQuery.error}
          onRetry={() => void pipelineQuery.refetch()}
        />
      </Page>
    );
  const pipeline = pipelineQuery.data;
  const publishedVersionId = pipeline.published_version_id;
  return (
    <Page>
      <PageHeader
        title={pipeline.name}
        description={
          pipeline.description ||
          "Pipeline metadata and immutable configuration versions."
        }
        actions={
          <div className="form-actions">
            {permissions.has("pipelines.update") && (
              <>
                <button
                  className="button button-secondary"
                  disabled={
                    validateMutation.isPending || !pipeline.current_version_id
                  }
                  onClick={() => validateMutation.mutate()}
                  type="button"
                >
                  <CheckCircle size={16} />
                  {validateMutation.isPending ? "Validating…" : "Validate"}
                </button>
                <button
                  className="button button-secondary"
                  disabled={pipeline.status === "archived"}
                  onClick={() => setDrawerOpen(true)}
                  type="button"
                >
                  <Plus size={16} /> New version
                </button>
                <button
                  className="button button-secondary"
                  disabled={
                    pipeline.status === "archived" || versionsQuery.isPending
                  }
                  onClick={() => {
                    if (builderOpen) {
                      setBuilderOpen(false);
                      return;
                    }
                    queryClient.removeQueries({
                      queryKey: [
                        "workspace",
                        workspace.id,
                        "pipelines",
                        pipelineId,
                        "draft",
                      ],
                      exact: true,
                    });
                    setBuilderOpen(true);
                  }}
                  type="button"
                >
                  <Workflow size={16} /> Visual builder
                </button>
                {pipeline.status === "published" ? (
                  <button
                    className="button button-secondary"
                    disabled={lifecycleMutation.isPending}
                    onClick={() => lifecycleMutation.mutate("pause")}
                    type="button"
                  >
                    <Pause size={16} /> Pause
                  </button>
                ) : pipeline.status === "paused" ? (
                  <button
                    className="button button-secondary"
                    disabled={lifecycleMutation.isPending}
                    onClick={() => lifecycleMutation.mutate("resume")}
                    type="button"
                  >
                    <Play size={16} /> Resume
                  </button>
                ) : null}
                {pipeline.status === "archived" ? (
                  <button
                    className="button button-secondary"
                    disabled={lifecycleMutation.isPending}
                    onClick={() => lifecycleMutation.mutate("restore")}
                    type="button"
                  >
                    <ArchiveRestore size={16} /> Restore
                  </button>
                ) : (
                  <button
                    className="button button-secondary"
                    disabled={lifecycleMutation.isPending}
                    onClick={() => {
                      if (window.confirm(`Archive "${pipeline.name}"?`)) {
                        lifecycleMutation.mutate("archive");
                      }
                    }}
                    type="button"
                  >
                    <Archive size={16} /> Archive
                  </button>
                )}
              </>
            )}
            {permissions.has("pipelines.create") && (
              <button
                className="button button-secondary"
                onClick={() => {
                  setDuplicateName(`Copy of ${pipeline.name}`);
                  setDuplicateDescription(pipeline.description ?? "");
                  setDuplicateDrawerOpen(true);
                }}
                type="button"
              >
                <Copy size={16} /> Duplicate
              </button>
            )}
            {permissions.has("pipelines.publish") &&
              pipeline.status !== "archived" &&
              pipeline.current_version_id &&
              pipeline.current_version_id !== pipeline.published_version_id && (
                <button
                  className="button button-primary"
                  disabled={publishMutation.isPending}
                  onClick={() => publishMutation.mutate()}
                  type="button"
                >
                  {publishMutation.isPending ? "Publishing…" : "Publish"}
                </button>
              )}
            {permissions.has("pipelines.execute") &&
              pipeline.status === "published" &&
              pipeline.published_version_id && (
                <button
                  className="button button-primary"
                  disabled={runMutation.isPending}
                  onClick={() => runMutation.mutate()}
                  type="button"
                >
                  <Play size={16} />
                  {runMutation.isPending ? "Queueing…" : "Run now"}
                </button>
              )}
          </div>
        }
      />
      {builderOpen &&
        (draftQuery.isPending ? (
          <LoadingState label="Loading saved pipeline draft" />
        ) : draftQuery.isError ? (
          <ErrorState
            error={draftQuery.error}
            onRetry={() => void draftQuery.refetch()}
          />
        ) : draftQuery.data ? (
          <LivePipelineBuilder
            pipelineId={pipelineId}
            workspaceId={workspace.id}
            canReadSources={permissions.has("data_sources.read")}
            pending={createVersion.isPending}
            initialDraft={draftQuery.data.data}
            onClose={() => setBuilderOpen(false)}
            onSave={(definition) =>
              createVersion.mutate({
                definition: JSON.stringify(definition),
                change_description: "Created with visual builder",
              })
            }
          />
        ) : null)}
      <div className="detail-grid">
        <div className="detail-card">
          <span>Status</span>
          <StatusBadge status={pipeline.status} />
        </div>
        <div className="detail-card">
          <span>Created</span>
          <strong>{formatDate(pipeline.created_at)}</strong>
        </div>
        <div className="detail-card">
          <span>Updated</span>
          <strong>{formatDate(pipeline.updated_at)}</strong>
        </div>
        <div className="detail-card">
          <span>Current version</span>
          <strong>
            {pipeline.current_version_id
              ? pipeline.current_version_id.slice(0, 8)
              : "Not assigned"}
          </strong>
        </div>
      </div>
      {validation && (
        <Section
          title="Latest validation"
          description="Validation results are returned by the orchestration API."
        >
          <div
            className={`inline-alert ${validation.valid ? "info-alert" : "error-alert"}`}
            role="status"
          >
            <strong>
              {validation.valid
                ? `Valid DAG · ${validation.execution_order.length} task(s)`
                : `${validation.errors.length} validation error(s)`}
            </strong>
            {validation.errors.map((error, index) => (
              <p key={`${error.code}-${index}`}>
                <code>{error.code}</code> · {error.message}
              </p>
            ))}
          </div>
        </Section>
      )}
      <Section
        id="schedules"
        title="Schedules"
        description="Schedules use IANA timezones and durable occurrence records."
      >
        {permissions.has("pipelines.update") && (
          <form className="form-stack" onSubmit={submitSchedule}>
            <label className="form-field">
              <span>Frequency preset</span>
              <select
                onChange={(event) => {
                  setScheduleCron(
                    event.target.value === "custom" ? "" : event.target.value,
                  );
                }}
                value={
                  [
                    "*/5 * * * *",
                    "*/15 * * * *",
                    "*/30 * * * *",
                    "0 * * * *",
                    "0 0 * * *",
                    "0 0 * * 1",
                    "0 0 1 * *",
                  ].includes(scheduleCron)
                    ? scheduleCron
                    : "custom"
                }
              >
                <option value="*/5 * * * *">Every 5 minutes</option>
                <option value="*/15 * * * *">Every 15 minutes</option>
                <option value="*/30 * * * *">Every 30 minutes</option>
                <option value="0 * * * *">Hourly</option>
                <option value="0 0 * * *">Daily</option>
                <option value="0 0 * * 1">Weekly</option>
                <option value="0 0 1 * *">Monthly</option>
                <option value="custom">Custom cron</option>
              </select>
            </label>
            <label className="form-field">
              <span>Cron expression</span>
              <input
                onChange={(event) => setScheduleCron(event.target.value)}
                required
                value={scheduleCron}
              />
            </label>
            <label className="form-field">
              <span>Timezone (IANA)</span>
              <input
                onChange={(event) => setScheduleTimezone(event.target.value)}
                required
                value={scheduleTimezone}
              />
            </label>
            <label className="form-field">
              <span>Misfire policy</span>
              <select
                onChange={(event) =>
                  setScheduleMisfire(
                    event.target.value as PipelineSchedule["misfire_policy"],
                  )
                }
                value={scheduleMisfire}
              >
                <option value="skip">Skip missed runs</option>
                <option value="latest">Run latest missed</option>
                <option value="catch_up">Bounded catch-up</option>
              </select>
            </label>
            <label className="form-field">
              <span>Overlap policy</span>
              <select
                onChange={(event) =>
                  setScheduleOverlap(
                    event.target.value as PipelineSchedule["overlap_policy"],
                  )
                }
                value={scheduleOverlap}
              >
                <option value="skip">Skip if a run is active</option>
                <option value="queue">Queue next run</option>
                <option value="allow">Allow overlap</option>
                <option value="cancel_previous">
                  Cancel previous then queue
                </option>
              </select>
            </label>
            <button
              className="button button-primary"
              disabled={
                createSchedule.isPending ||
                !pipeline.published_version_id ||
                pipeline.status !== "published"
              }
              type="submit"
            >
              <CalendarClock size={16} />
              {createSchedule.isPending ? "Creating…" : "Create schedule"}
            </button>
          </form>
        )}
        {schedulesQuery.isPending ? (
          <LoadingState label="Loading schedules" />
        ) : schedulesQuery.isError ? (
          <ErrorState
            error={schedulesQuery.error}
            onRetry={() => void schedulesQuery.refetch()}
          />
        ) : schedulesQuery.data.length === 0 ? (
          <EmptyState
            title="No schedules"
            description="Create a schedule to trigger this published pipeline."
          />
        ) : (
          <div className="version-list">
            {schedulesQuery.data.map((schedule) => (
              <article className="version-row" key={schedule.id}>
                <div>
                  <strong>
                    <code>{schedule.cron_expression}</code> ·{" "}
                    {schedule.timezone}
                  </strong>
                  <p>
                    Next:{" "}
                    {schedule.next_run_at
                      ? formatDate(schedule.next_run_at)
                      : "Not scheduled"}
                  </p>
                  <small>
                    Misfire: {schedule.misfire_policy} · Overlap:{" "}
                    {schedule.overlap_policy}
                  </small>
                  <ScheduleHistory
                    workspaceId={workspace.id}
                    pipelineId={pipelineId}
                    schedule={schedule}
                  />
                </div>
                <StatusBadge status={schedule.enabled ? "active" : "paused"} />
                {permissions.has("pipelines.update") && (
                  <button
                    className="button button-secondary"
                    disabled={updateSchedule.isPending}
                    onClick={() =>
                      updateSchedule.mutate({
                        scheduleId: schedule.id,
                        enabled: !schedule.enabled,
                      })
                    }
                    type="button"
                  >
                    {schedule.enabled ? "Pause" : "Resume"}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </Section>
      <Section
        title="Version history"
        description="Published versions are immutable and each execution binds to a specific version."
      >
        {versionsQuery.isPending ? (
          <LoadingState label="Loading versions" />
        ) : versionsQuery.isError ? (
          <ErrorState
            error={versionsQuery.error}
            onRetry={() => void versionsQuery.refetch()}
          />
        ) : versionsQuery.data.length === 0 ? (
          <EmptyState
            title="No versions yet"
            description="Create a version to store the initial pipeline definition."
          />
        ) : (
          <div className="version-list">
            {versionsQuery.data.map((version) => (
              <article className="version-row" key={version.id}>
                <div>
                  <strong>Version {version.version_number}</strong>
                  <p>{version.change_description || "No change description"}</p>
                  <small>
                    {formatDate(version.created_at)} · SHA-256{" "}
                    {version.configuration_hash.slice(0, 12)}
                  </small>
                </div>
                <button
                  aria-label={`Copy version ${version.version_number} configuration hash`}
                  className="icon-button"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(version.configuration_hash)
                      .then(
                        () => notify.success("Configuration hash copied."),
                        () =>
                          notify.error(
                            "Could not copy the configuration hash.",
                          ),
                      )
                  }
                  type="button"
                >
                  <Copy size={15} />
                </button>
                {permissions.has("pipelines.update") &&
                  pipeline.status !== "archived" &&
                  version.id !== pipeline.current_version_id && (
                    <button
                      className="button button-secondary"
                      disabled={restoreVersionMutation.isPending}
                      onClick={() => restoreVersionMutation.mutate(version.id)}
                      type="button"
                    >
                      <RotateCcw size={15} /> Restore as draft
                    </button>
                  )}
                {publishedVersionId && version.id !== publishedVersionId && (
                  <button
                    className="button button-secondary"
                    onClick={() =>
                      setComparisonPair({
                        baseVersionId: publishedVersionId,
                        targetVersionId: version.id,
                      })
                    }
                    type="button"
                  >
                    Compare to published
                  </button>
                )}
                <pre className="json-viewer">
                  <code>{JSON.stringify(version.definition, null, 2)}</code>
                </pre>
              </article>
            ))}
          </div>
        )}
        {comparisonPair && (
          <div className="inline-alert info-alert" role="status">
            <div className="form-actions">
              <strong>Version comparison</strong>
              <button
                className="button button-secondary"
                onClick={() => setComparisonPair(null)}
                type="button"
              >
                Close comparison
              </button>
            </div>
            {comparisonQuery.isPending ? (
              <LoadingState label="Comparing pipeline versions" />
            ) : comparisonQuery.isError ? (
              <ErrorState
                error={comparisonQuery.error}
                onRetry={() => void comparisonQuery.refetch()}
              />
            ) : comparisonQuery.data.identical ? (
              <p>
                Versions {comparisonQuery.data.base_version_number} and{" "}
                {comparisonQuery.data.target_version_number} are identical.
              </p>
            ) : (
              <>
                <p>
                  Changed definition paths between versions{" "}
                  {comparisonQuery.data.base_version_number} and{" "}
                  {comparisonQuery.data.target_version_number}:
                </p>
                <ul>
                  {comparisonQuery.data.changed_paths.map((path) => (
                    <li key={path}>
                      <code>{path}</code>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </Section>
      <Drawer
        description="Create a versioned DAG definition. Only supported task types can be published."
        onOpenChange={setDrawerOpen}
        open={drawerOpen}
        title="Create pipeline version"
      >
        <VersionForm
          onCancel={() => setDrawerOpen(false)}
          onSubmit={(values) => createVersion.mutate(values)}
          pending={createVersion.isPending}
        />
      </Drawer>
      <Drawer
        description="A duplicate starts as a separate draft and never inherits an enabled schedule."
        onOpenChange={setDuplicateDrawerOpen}
        open={duplicateDrawerOpen}
        title="Duplicate pipeline"
      >
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            duplicateMutation.mutate();
          }}
        >
          <label className="form-field">
            <span>Pipeline name</span>
            <input
              maxLength={255}
              minLength={2}
              onChange={(event) => setDuplicateName(event.target.value)}
              required
              value={duplicateName}
            />
          </label>
          <label className="form-field">
            <span>Description</span>
            <textarea
              maxLength={1000}
              onChange={(event) => setDuplicateDescription(event.target.value)}
              rows={3}
              value={duplicateDescription}
            />
          </label>
          <div className="form-actions">
            <button
              className="button button-secondary"
              disabled={duplicateMutation.isPending}
              onClick={() => setDuplicateDrawerOpen(false)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button-primary"
              disabled={duplicateMutation.isPending}
              type="submit"
            >
              {duplicateMutation.isPending
                ? "Duplicating…"
                : "Create draft copy"}
            </button>
          </div>
        </form>
      </Drawer>
    </Page>
  );
}
