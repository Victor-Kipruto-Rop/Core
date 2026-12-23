"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import { formatDate } from "@/lib/format";
import type { MonitoringAlert } from "@/lib/api/client";
import "./workspace-alerts.css";

const kind: Record<MonitoringAlert["resource_type"], string> = {
  pipeline_run: "Pipeline",
  ingestion_run: "Ingestion",
  processing_run: "Processing",
};

export function WorkspaceAlerts({
  alerts,
  workspaceSlug,
  canOpenRun,
  canAcknowledge,
  pending,
  error,
  onAcknowledge,
}: {
  alerts: MonitoringAlert[];
  workspaceSlug: string;
  canOpenRun: boolean;
  canAcknowledge: boolean;
  pending: boolean;
  error: unknown;
  onAcknowledge: (alert: MonitoringAlert, note?: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const visible = alerts.filter(
    (alert) =>
      (type === "" || alert.resource_type === type) &&
      (filter === "all" || (filter === "acknowledged") === alert.acknowledged),
  );
  const pendingCount = alerts.filter((alert) => !alert.acknowledged).length;
  return (
    <Section
      title="Failed workspace operations"
      description="Recorded pipeline, ingestion and processing failures from the last 30 days, up to 100 per type. This is not an alert-delivery log."
    >
      <dl className="workspace-alert-totals">
        <div>
          <dt>Returned failures</dt>
          <dd>{alerts.length}</dd>
        </div>
        <div>
          <dt>Unacknowledged</dt>
          <dd>{pendingCount}</dd>
        </div>
        <div>
          <dt>Acknowledged</dt>
          <dd>{alerts.length - pendingCount}</dd>
        </div>
      </dl>
      <div className="workspace-alert-filters">
        <label className="form-field">
          <span>Operation</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All operations</option>
            {Object.entries(kind).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Acknowledgment status</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All failures</option>
            <option value="open">Unacknowledged</option>
            <option value="acknowledged">Acknowledged</option>
          </select>
        </label>
      </div>
      {error != null && <ErrorState error={error} />}
      {!visible.length ? (
        <EmptyState
          title="No failures match"
          description="Change the operation or acknowledgment filters."
        />
      ) : (
        <ul
          className="workspace-alert-list"
          aria-label="Workspace failure alerts"
        >
          {visible.map((alert) => (
            <li key={alert.fingerprint}>
              <div>
                <small>
                  {kind[alert.resource_type]} · {formatDate(alert.created_at)}
                </small>
                <h3>{alert.summary}</h3>
                <p>
                  Run <code>{alert.resource_id}</code>
                </p>
                {alert.resource_type === "pipeline_run" && canOpenRun && (
                  <Link
                    className="text-button"
                    href={`/w/${encodeURIComponent(workspaceSlug)}/pipeline-runs/${encodeURIComponent(alert.resource_id)}`}
                  >
                    Open pipeline run
                  </Link>
                )}
              </div>
              <div className="workspace-alert-action">
                <p>
                  <strong>
                    {alert.acknowledged ? "Acknowledged" : "Unacknowledged"}
                  </strong>
                </p>
                {alert.acknowledged && alert.acknowledged_at && (
                  <small>{formatDate(alert.acknowledged_at)}</small>
                )}
                {alert.acknowledgement_note && (
                  <p>{alert.acknowledgement_note}</p>
                )}
                {canAcknowledge &&
                  !alert.acknowledged &&
                  (selected === alert.fingerprint ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!pending)
                          onAcknowledge(alert, note.trim() || undefined);
                      }}
                    >
                      <label className="form-field">
                        <span>Note (optional)</span>
                        <textarea
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          rows={2}
                          maxLength={500}
                        />
                      </label>
                      <div className="workspace-alert-buttons">
                        <button
                          type="submit"
                          className="button button-primary"
                          disabled={pending}
                        >
                          {pending ? "Saving…" : "Confirm acknowledgment"}
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={pending}
                          onClick={() => setSelected("")}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={pending}
                      onClick={() => {
                        setSelected(alert.fingerprint);
                        setNote("");
                      }}
                    >
                      Acknowledge
                    </button>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
