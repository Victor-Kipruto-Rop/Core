"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Search,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type Pipeline, type PipelineSchedule } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./schedule-console.css";

export function SchedulesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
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
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending)) {
    return (
      <Page>
        <LoadingState label="Checking access to schedules" />
      </Page>
    );
  }
  if (!workspace || !permissions.has("pipelines.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <ScheduleConsole
      key={workspace.id}
      workspaceId={workspace.id}
      slug={workspace.slug}
      canUpdate={permissions.has("pipelines.update")}
    />
  );
}

type Pending = {
  schedule: PipelineSchedule;
  pipelineId: string;
  enable: boolean;
};

function ScheduleConsole({
  workspaceId,
  slug,
  canUpdate,
}: {
  workspaceId: string;
  slug: string;
  canUpdate: boolean;
}) {
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [committedSearch, setCommittedSearch] = useState("");
  const [selected, setSelected] = useState<Pipeline | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const base = `/w/${encodeURIComponent(slug)}`;
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setCommittedSearch(search.trim());
      setPage(1);
    }, 240);
    return () => window.clearTimeout(timeout);
  }, [search]);
  const pipelines = useQuery({
    queryKey: queryKeys.pipelines(workspaceId, page, committedSearch),
    queryFn: ({ signal }) =>
      api.pipelines(workspaceId, { page, search: committedSearch, signal }),
  });
  const pipeline = useQuery({
    queryKey: queryKeys.pipeline(workspaceId, selected?.id ?? ""),
    queryFn: ({ signal }) => api.pipeline(workspaceId, selected!.id, signal),
    enabled: Boolean(selected),
  });
  const schedules = useQuery({
    queryKey: queryKeys.pipelineSchedules(workspaceId, selected?.id ?? ""),
    queryFn: ({ signal }) =>
      api.pipelineSchedules(workspaceId, selected!.id, signal),
    enabled: Boolean(selected),
  });
  const mutation = useMutation({
    mutationFn: ({ schedule, pipelineId, enable }: Pending) =>
      api.updatePipelineSchedule(workspaceId, pipelineId, schedule.id, {
        enabled: enable,
      }),
    onSuccess: async (response, change) => {
      const key = queryKeys.pipelineSchedules(workspaceId, change.pipelineId);
      cache.setQueryData<PipelineSchedule[]>(key, (current) =>
        current?.map((item) =>
          item.id === change.schedule.id ? response.data : item,
        ),
      );
      setNotice(change.enable ? "Schedule enabled." : "Schedule paused.");
      setPending(null);
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const searching = search.trim() !== committedSearch;
  const options = pipelines.data?.data ?? [];
  const rows = schedules.data ?? [];
  const published =
    pipeline.data?.data.status === "published" &&
    Boolean(pipeline.data.data.published_version_id);
  const toggle = (schedule: PipelineSchedule, button: HTMLButtonElement) => {
    if (!selected || !canUpdate || (!schedule.enabled && !published)) return;
    trigger.current = button;
    setNotice("");
    mutation.reset();
    setPending({
      schedule,
      pipelineId: selected.id,
      enable: !schedule.enabled,
    });
  };

  return (
    <Page className="schedule-console">
      <header className="schedule-hero">
        <div>
          <p className="schedule-kicker">
            <CalendarClock aria-hidden="true" size={17} /> Data engineering
          </p>
          <h1>Schedules</h1>
          <p>
            Pick a pipeline to see when it is due to run, in its configured time
            zone. Review recurrence and manage scheduled execution without
            changing the pipeline definition.
          </p>
          <Link className="schedule-hero-link" href={`${base}/pipelines`}>
            <Workflow aria-hidden="true" size={16} /> Browse pipelines
          </Link>
        </div>
        <aside className="schedule-hero-note" aria-label="Scheduling behavior">
          <Clock3 aria-hidden="true" size={20} />
          <div>
            <strong>Schedules follow published versions</strong>
            <p>
              Only a published pipeline can enable a schedule. Manual and
              scheduled executions appear in Pipeline runs.
            </p>
          </div>
        </aside>
      </header>
      <section
        className="schedule-panel"
        aria-labelledby="schedule-select-title"
      >
        <header className="schedule-panel-heading">
          <div>
            <p className="schedule-kicker">Scope</p>
            <h2 id="schedule-select-title">Choose a pipeline</h2>
            <p>Schedules are loaded for one workspace pipeline at a time.</p>
          </div>
          {selected && (
            <Link
              className="button button-secondary"
              href={`${base}/pipelines/${encodeURIComponent(selected.id)}#schedules`}
            >
              Open pipeline <ArrowUpRight aria-hidden="true" size={15} />
            </Link>
          )}
        </header>
        <div className="schedule-picker">
          <label className="form-field">
            <span>Find a pipeline</span>
            <span className="search-field">
              <Search aria-hidden="true" size={15} />
              <input
                maxLength={255}
                placeholder="Search pipelines"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </span>
          </label>
          <label className="form-field">
            <span>Pipeline</span>
            <select
              ref={picker}
              disabled={searching || pipelines.isPending || pipelines.isError}
              value={selected?.id ?? ""}
              onChange={(event) => {
                const v = event.target.value;
                if (v !== selected?.id) {
                  setNotice("");
                  setSelected(options.find((item) => item.id === v) ?? null);
                }
              }}
            >
              <option value="">Choose a pipeline</option>
              {selected &&
                !options.some((option) => option.id === selected.id) && (
                  <option value={selected.id}>
                    {selected.name} (selected)
                  </option>
                )}
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {searching || pipelines.isPending ? (
          <div className="schedule-state">
            <LoadingState label="Loading pipeline options" />
          </div>
        ) : pipelines.isError ? (
          <div className="schedule-state">
            <ErrorState
              error={pipelines.error}
              onRetry={() => void pipelines.refetch()}
            />
          </div>
        ) : !options.length ? (
          <p className="schedule-picker-message" role="status">
            {committedSearch
              ? "No pipelines match this search."
              : "There are no pipelines in this workspace."}
          </p>
        ) : (
          (pipelines.data?.pagination.total_pages ?? 0) > 1 && (
            <nav aria-label="Pipeline option pages" className="schedule-pager">
              <span>
                Page {page} of {pipelines.data?.pagination.total_pages}
              </span>
              <div>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft aria-hidden="true" size={14} /> Previous
                </button>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={
                    page >= (pipelines.data?.pagination.total_pages ?? 1)
                  }
                  onClick={() => setPage(page + 1)}
                >
                  Next <ChevronRight aria-hidden="true" size={14} />
                </button>
              </div>
            </nav>
          )
        )}
      </section>
      <section className="schedule-panel" aria-labelledby="schedule-list-title">
        <header className="schedule-panel-heading">
          <div>
            <p className="schedule-kicker">Recurrence</p>
            <h2 id="schedule-list-title">
              {selected ? `${selected.name} schedules` : "Pipeline schedules"}
            </h2>
            {selected && schedules.isSuccess && (
              <p>
                {rows.filter((item) => item.enabled).length} enabled ·{" "}
                {rows.filter((item) => !item.enabled).length} paused
              </p>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
        </header>
        {!selected ? (
          <div className="schedule-state">
            <EmptyState
              title="No pipeline selected"
              description="Choose a pipeline above to load its schedules."
            />
          </div>
        ) : schedules.isPending ? (
          <div className="schedule-state">
            <LoadingState label="Loading pipeline schedules" />
          </div>
        ) : schedules.isError ? (
          <div className="schedule-state">
            <ErrorState
              error={schedules.error}
              onRetry={() => void schedules.refetch()}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="schedule-state">
            <EmptyState
              title="No schedules configured"
              description={
                canUpdate
                  ? "Open this pipeline to create a schedule."
                  : "This pipeline does not have scheduled runs."
              }
            />
          </div>
        ) : (
          <>
            {canUpdate && pipeline.isError && (
              <div className="schedule-state">
                <ErrorState
                  error={pipeline.error}
                  onRetry={() => void pipeline.refetch()}
                />
              </div>
            )}
            {canUpdate && pipeline.isSuccess && !published && (
              <p className="schedule-picker-message">
                Publish this pipeline before enabling a schedule.
              </p>
            )}
            <ul className="schedule-records" aria-label="Schedules">
              {rows.map((schedule) => (
                <li key={schedule.id}>
                  <div className="schedule-pattern">
                    <span aria-hidden="true">
                      <CalendarClock size={21} />
                    </span>
                    <div>
                      <code>
                        {schedule.cron_expression ?? schedule.schedule_type}
                      </code>
                      <small>{schedule.timezone}</small>
                    </div>
                  </div>
                  <dl className="schedule-meta">
                    <div>
                      <dt>Status</dt>
                      <dd>
                        <StatusBadge
                          status={schedule.enabled ? "enabled" : "paused"}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>Next run</dt>
                      <dd>
                        {schedule.enabled && schedule.next_run_at ? (
                          <time dateTime={schedule.next_run_at}>
                            {scheduleTime(
                              schedule.next_run_at,
                              schedule.timezone,
                            )}
                          </time>
                        ) : (
                          "Not scheduled"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Missed / overlap</dt>
                      <dd>
                        {schedule.misfire_policy.replaceAll("_", " ")} /{" "}
                        {schedule.overlap_policy.replaceAll("_", " ")}
                      </dd>
                    </div>
                  </dl>
                  {canUpdate && (
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={
                        mutation.isPending || (!schedule.enabled && !published)
                      }
                      onClick={(event) => toggle(schedule, event.currentTarget)}
                    >
                      {schedule.enabled ? "Pause schedule" : "Enable schedule"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {canUpdate && (
        <Drawer
          open={Boolean(pending)}
          onOpenChange={(open) => {
            if (!open && !mutation.isPending) setPending(null);
          }}
          onCloseAutoFocus={(event) => {
            const target =
              trigger.current?.isConnected && !trigger.current.disabled
                ? trigger.current
                : picker.current;
            if (target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
          title={pending?.enable ? "Enable schedule" : "Pause schedule"}
          description={
            pending?.enable
              ? "Core will calculate the next occurrence for this published pipeline."
              : "Queued occurrences that have not launched will be skipped. This does not cancel an existing run."
          }
        >
          {pending && (
            <div className="form-stack">
              <p>
                <strong>{selected?.name}</strong>
                <br />
                <code>
                  {pending.schedule.cron_expression ??
                    pending.schedule.schedule_type}
                </code>{" "}
                · {pending.schedule.timezone}
              </p>
              {mutation.isError && <ErrorState error={mutation.error} />}
              <div className="form-actions">
                <button
                  className="button button-secondary"
                  disabled={mutation.isPending}
                  onClick={() => setPending(null)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className={
                    pending.enable
                      ? "button button-primary"
                      : "button button-danger"
                  }
                  disabled={mutation.isPending}
                  type="button"
                  onClick={() => mutation.mutate(pending)}
                >
                  {mutation.isPending
                    ? "Saving…"
                    : pending.enable
                      ? "Confirm enable"
                      : "Confirm pause"}
                </button>
              </div>
            </div>
          )}
        </Drawer>
      )}
    </Page>
  );
}

function scheduleTime(value: string, zone: string): string {
  try {
    return new Intl.DateTimeFormat("en", {
      timeZone: zone,
      timeZoneName: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return "Time unavailable";
  }
}
