"use client";

import { useState } from "react";
import { EmptyState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate } from "@/lib/format";
import type { MonitoringServices } from "@/lib/api/client";
import "./workspace-services.css";

type Service = MonitoringServices["services"][number];

function checkState(service: Service, snapshot: MonitoringServices) {
  if (service.check_state) return service.check_state;
  if (!service.last_checked_at) return "not_checked";
  const age =
    Date.parse(snapshot.observed_at) - Date.parse(service.last_checked_at);
  if (!Number.isFinite(age) || age < 0) return "invalid_timestamp";
  return age > snapshot.stale_after_seconds * 1000 ? "stale" : "recent";
}

export function serviceEvidence(
  service: Service,
  snapshot: MonitoringServices,
) {
  const check = checkState(service, snapshot);
  if (check === "not_checked") return { label: "Not checked", tone: "neutral" };
  if (check === "stale") return { label: "Stale check", tone: "neutral" };
  if (check === "invalid_timestamp")
    return { label: "Invalid check time", tone: "neutral" };
  if (service.kind === "data_source")
    return { label: "Checked, result unavailable", tone: "neutral" };
  if (service.health === "healthy")
    return { label: "Passed last check", tone: "positive" };
  if (["unhealthy", "error", "failed"].includes(service.health))
    return { label: "Failed last check", tone: "negative" };
  if (["degraded", "warning"].includes(service.health))
    return { label: "Degraded at last check", tone: "negative" };
  return { label: "Outcome unavailable", tone: "neutral" };
}

export function WorkspaceServices({
  snapshot,
}: {
  snapshot: MonitoringServices;
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const rows = snapshot.services.map((service) => ({
    service,
    evidence: serviceEvidence(service, snapshot),
  }));
  const visible = rows.filter(
    ({ service, evidence }) =>
      (filter === "all" || filter === evidence.tone) &&
      service.name
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  const totals = rows.reduce(
    (counts, { evidence }) => {
      if (evidence.tone === "positive") counts.pass += 1;
      else if (evidence.tone === "negative") counts.issues += 1;
      else counts.unconfirmed += 1;
      return counts;
    },
    { pass: 0, issues: 0, unconfirmed: 0 },
  );
  return (
    <Section
      title="Connection checks"
      description="Workspace connections only. A stored check is not a live uptime probe."
    >
      <dl className="service-check-totals">
        <div>
          <dt>Recent passes</dt>
          <dd>{totals.pass}</dd>
        </div>
        <div>
          <dt>Recent issues</dt>
          <dd>{totals.issues}</dd>
        </div>
        <div>
          <dt>Unconfirmed</dt>
          <dd>{totals.unconfirmed}</dd>
        </div>
      </dl>
      <p className="monitoring-section-note">
        Snapshot {formatDate(snapshot.observed_at)}. Checks older than{" "}
        {Math.floor(snapshot.stale_after_seconds / 60)} minutes are stale. Data
        source checks record an attempt, not its outcome.
      </p>
      {rows.length === 0 ? (
        <EmptyState
          title="No services configured"
          description="Connect a data source or storage service before checks appear here."
        />
      ) : (
        <>
          <div className="service-check-filters">
            <label className="form-field">
              <span>Find a service</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Check evidence</span>
              <select
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All services</option>
                <option value="positive">Recent passes</option>
                <option value="negative">Recent issues</option>
                <option value="neutral">Unconfirmed</option>
              </select>
            </label>
          </div>
          {visible.length === 0 ? (
            <EmptyState
              title="No services match"
              description="Change the check filter or search term."
            />
          ) : (
            <ul
              className="service-check-results"
              aria-label="Workspace services"
            >
              {visible.map(({ service, evidence }) => (
                <li key={`${service.kind}:${service.id}`}>
                  <div>
                    <h3>{service.name}</h3>
                    <p>
                      {service.kind === "data_source"
                        ? "Data source"
                        : "Storage connection"}
                    </p>
                  </div>
                  <dl>
                    <div>
                      <dt>Check evidence</dt>
                      <dd>
                        <span
                          className="service-evidence"
                          data-tone={evidence.tone}
                        >
                          {evidence.label}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>Lifecycle</dt>
                      <dd>
                        <StatusBadge status={service.lifecycle_status} />
                      </dd>
                    </div>
                    <div>
                      <dt>Last attempted check</dt>
                      <dd>
                        {service.last_checked_at
                          ? formatDate(service.last_checked_at)
                          : "No attempt recorded"}
                      </dd>
                    </div>
                    <div>
                      <dt>Last successful sync</dt>
                      <dd>
                        {service.kind === "storage_connection"
                          ? "Not applicable"
                          : service.last_success_at
                            ? formatDate(service.last_success_at)
                            : "No sync recorded"}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}
