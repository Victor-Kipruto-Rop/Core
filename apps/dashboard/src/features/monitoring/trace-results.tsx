"use client";

import { useState } from "react";
import { EmptyState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import type {
  MonitoringPeriod,
  MonitoringTracesResponse,
} from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import "./trace-results.css";

function safeIso(value: string | null | undefined) {
  if (!value || !/^\d{1,19}$/.test(value)) return undefined;
  const date = new Date(Number(value) / 1_000_000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function TraceResults({
  response,
  period,
}: {
  response: MonitoringTracesResponse;
  period: MonitoringPeriod;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const hits = response.data.filter((trace) =>
    [trace.traceID, trace.rootTraceName, trace.rootServiceName].some((value) =>
      value?.toLowerCase().includes(term),
    ),
  );
  const withheld = response.meta?.telemetry_state === "unverified_entries";
  return (
    <Section
      title="Workspace traces"
      description={`Tempo summaries in the ${period} window. Search applies to the latest ${response.meta?.limit ?? 50} returned traces, not to every span.`}
    >
      {response.meta?.telemetry_state === "partial" && (
        <p className="monitoring-section-note" role="status">
          Some trace summaries could not be verified and were withheld.
        </p>
      )}
      {response.data.length === 0 ? (
        <EmptyState
          title={withheld ? "No verified traces" : "No recent traces"}
          description={
            withheld
              ? "The backend returned unusable trace summaries."
              : "Tempo is reachable but returned no traces for this workspace and window."
          }
        />
      ) : (
        <>
          <label className="form-field trace-search">
            <span>Find a trace</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {hits.length === 0 ? (
            <EmptyState
              title="No traces match"
              description="Try another trace ID, operation or service."
            />
          ) : (
            <ul className="trace-result-list" aria-label="Trace summaries">
              {hits.map((trace) => {
                const iso = safeIso(trace.startTimeUnixNano);
                return (
                  <li key={trace.traceID}>
                    <div>
                      <h3>
                        {trace.rootTraceName || "Root operation unavailable"}
                      </h3>
                      <code>{trace.traceID}</code>
                    </div>
                    <dl>
                      <div>
                        <dt>Root service</dt>
                        <dd>{trace.rootServiceName || "Not reported"}</dd>
                      </div>
                      <div>
                        <dt>Duration</dt>
                        <dd>
                          {typeof trace.durationMs === "number" &&
                          Number.isFinite(trace.durationMs) &&
                          trace.durationMs >= 0
                            ? `${trace.durationMs.toFixed(2)} ms`
                            : "Not measured"}
                        </dd>
                      </div>
                      <div>
                        <dt>Started</dt>
                        <dd>
                          <time dateTime={iso}>
                            {iso ? formatDate(iso) : "Not reported"}
                          </time>
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}
