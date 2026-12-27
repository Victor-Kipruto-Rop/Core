"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CoreWordmark } from "@/components/core-mark";

type ServiceStatus =
  | "operational"
  | "degraded"
  | "partial_outage"
  | "major_outage"
  | "maintenance"
  | "unknown";
type UptimePeriod = "7d" | "30d" | "90d";

type Service = {
  slug: string;
  name: string;
  group: string;
  description: string;
  status: ServiceStatus;
  monitoring_state: "fresh" | "stale" | "unavailable";
  last_updated: string | null;
};

type Performance = {
  period: string;
  state: "measured" | "insufficient_samples" | "incomplete";
  source: string;
  success_rate: number | null;
  median_response_time_ms: number | null;
  p95_response_time_ms: number | null;
};

type StatusSummary = {
  overall: {
    status: ServiceStatus;
    message: string;
    coverage: string;
  };
  services: Service[];
  performance: Performance;
  last_updated: string | null;
  limitations: string[];
};

type UptimePoint = {
  date: string;
  uptime_percent: number | null;
  coverage_percent: number;
  state: "measured" | "incomplete";
};

type UptimeHistory = {
  service: string;
  period: UptimePeriod;
  points: UptimePoint[];
  source: string;
  maintenance_included: boolean;
};

const statusNames: Record<ServiceStatus, string> = {
  operational: "Operational",
  degraded: "Degraded performance",
  partial_outage: "Partial outage",
  major_outage: "Major outage",
  maintenance: "Scheduled maintenance",
  unknown: "Status unavailable",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isServiceStatus(value: unknown): value is ServiceStatus {
  return typeof value === "string" && Object.hasOwn(statusNames, value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isService(value: unknown): value is Service {
  return (
    isRecord(value) &&
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.group === "string" &&
    typeof value.description === "string" &&
    isServiceStatus(value.status) &&
    (value.monitoring_state === "fresh" ||
      value.monitoring_state === "stale" ||
      value.monitoring_state === "unavailable") &&
    (typeof value.last_updated === "string" || value.last_updated === null)
  );
}

function isStatusSummary(value: unknown): value is StatusSummary {
  if (!isRecord(value)) return false;
  const overall = value.overall;
  const performance = value.performance;
  return (
    isRecord(overall) &&
    isServiceStatus(overall.status) &&
    typeof overall.message === "string" &&
    typeof overall.coverage === "string" &&
    Array.isArray(value.services) &&
    value.services.every(isService) &&
    isRecord(performance) &&
    typeof performance.period === "string" &&
    (performance.state === "measured" ||
      performance.state === "insufficient_samples" ||
      performance.state === "incomplete") &&
    typeof performance.source === "string" &&
    isNullableNumber(performance.success_rate) &&
    isNullableNumber(performance.median_response_time_ms) &&
    isNullableNumber(performance.p95_response_time_ms) &&
    (typeof value.last_updated === "string" || value.last_updated === null) &&
    Array.isArray(value.limitations) &&
    value.limitations.every((item: unknown) => typeof item === "string")
  );
}

function isUptimeHistory(value: unknown): value is UptimeHistory {
  if (!isRecord(value)) return false;
  return (
    typeof value.service === "string" &&
    (value.period === "7d" || value.period === "30d" || value.period === "90d") &&
    Array.isArray(value.points) &&
    value.points.every(
      (point: unknown) =>
        isRecord(point) &&
        typeof point.date === "string" &&
        isNullableNumber(point.uptime_percent) &&
        typeof point.coverage_percent === "number" &&
        Number.isFinite(point.coverage_percent) &&
        (point.state === "measured" || point.state === "incomplete"),
    ) &&
    typeof value.source === "string" &&
    typeof value.maintenance_included === "boolean"
  );
}

async function loadSummary(): Promise<StatusSummary> {
  const response = await fetch("/api/v1/status/summary?period=24h", {
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Status summary request failed.");
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !isStatusSummary(payload.data)) {
    throw new Error("Status summary response is invalid.");
  }
  return payload.data;
}

async function loadUptime(period: UptimePeriod): Promise<UptimeHistory> {
  const response = await fetch(
    `/api/v1/status/services/core-api/uptime?period=${period}`,
    { cache: "no-store" },
  );
  if (!response.ok) throw new Error("Uptime history request failed.");
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !isUptimeHistory(payload.data)) {
    throw new Error("Uptime history response is invalid.");
  }
  return payload.data;
}

function formatTime(value: string | null): string {
  if (!value) return "No current measurement";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No current measurement";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

function pointLabel(point: UptimePoint): string {
  if (point.uptime_percent === null) {
    return `${point.date}: incomplete monitoring coverage, ${point.coverage_percent}% recorded`;
  }
  return `${point.date}: ${point.uptime_percent}% measured availability, ${point.coverage_percent}% coverage`;
}

function makeNinetyDayTimeline(points: UptimePoint[]): UptimePoint[] {
  const pointsByDate = new Map(points.map((point) => [point.date, point]));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  return Array.from({ length: 90 }, (_, index) => {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - (89 - index));
    const dateKey = date.toISOString().slice(0, 10);
    return (
      pointsByDate.get(dateKey) ?? {
        date: dateKey,
        uptime_percent: null,
        coverage_percent: 0,
        state: "incomplete",
      }
    );
  });
}

function isDocumentVisible(): boolean {
  return document.visibilityState === "visible";
}

export function StatusLive() {
  const [summary, setSummary] = useState<StatusSummary | null>(null);
  const [uptime, setUptime] = useState<UptimeHistory | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [historyError, setHistoryError] = useState(false);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let retryCount = 0;
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      if (
        !active ||
        inFlight ||
        !isDocumentVisible()
      ) {
        return;
      }

      inFlight = true;
      let failed = false;
      try {
        const nextSummary = await loadSummary();
        if (active) {
          setSummary(nextSummary);
          setRefreshError(false);
        }
        retryCount = 0;
      } catch {
        failed = true;
        if (active) setRefreshError(true);
        retryCount += 1;
      } finally {
        inFlight = false;
        if (active) setIsRefreshing(false);
        if (active && isDocumentVisible()) {
          const delay = failed
            ? Math.min(300_000, 60_000 * 2 ** Math.min(retryCount, 3))
            : 60_000;
          timer = setTimeout(() => void refresh(), delay);
        }
      }
    }

    function onVisibilityChange() {
      if (!isDocumentVisible()) {
        clearTimeout(timer);
      } else {
        clearTimeout(timer);
        void refresh();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    setUptime(null);
    setHistoryError(false);

    async function refreshHistory() {
      try {
        const history = await loadUptime("90d");
        if (active) setUptime(history);
      } catch {
        if (active) setHistoryError(true);
      }
    }

    void refreshHistory();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const service = summary?.services.find((item) => item.slug === "core-api");
  const services = summary?.services ?? [];
  const serviceGroups = Array.from(new Set(services.map((item) => item.group))).map(
    (group) => ({
      name: group,
      services: services.filter((item) => item.group === group),
    }),
  );
  const overallStatus = refreshError
    ? "unknown"
    : (summary?.overall.status ?? "unknown");
  const overallHeading =
    !summary && !refreshError
      ? "Checking status"
      : overallStatus === "major_outage"
        ? "Major outage"
        : statusNames[overallStatus];
  return (
    <div className="public-status-page">
      <header className="public-status-header">
        <div className="public-status-header-inner">
          <div className="public-status-brand">
            <Link aria-label="Core home" className="brand-link" href="/">
              <CoreWordmark />
            </Link>
            <span className="public-status-title">System status</span>
          </div>
          <nav aria-label="Status navigation" className="public-status-nav">
            <Link href="/">Core home</Link>
          </nav>
        </div>
      </header>

      <main className="public-status-main" id="main-content">
        <div className="public-status-container">
          <section
            aria-labelledby="status-heading"
            className={`status-overview status-overview--${overallStatus}`}
          >
            <div className="status-overview-title">
              <span
                aria-hidden="true"
                className={`status-dot status-dot--${overallStatus}`}
              />
              <h1 id="status-heading">{overallHeading}</h1>
            </div>
            <div className="status-last-checked">
              <span>Last checked</span>
              <span>
                {formatTime(summary?.last_updated ?? null)}
              </span>
              <button
                disabled={isRefreshing}
                onClick={() => {
                  setIsRefreshing(true);
                  setRefreshKey((key) => key + 1);
                }}
                type="button"
              >
                {isRefreshing ? "Refreshing…" : "Refresh"}
              </button>
            </div>
          </section>

          {refreshError && (
            <p className="status-refresh-warning" role="status">
              The current service status is unknown until monitoring data can
              be refreshed.
              {service && service.status !== "unknown" && service.last_updated
                ? ` Last confirmed: ${statusNames[service.status]} at ${formatTime(service.last_updated)}.`
                : ""}
            </p>
          )}

          <section aria-label="Services" className="status-content-section">
              {serviceGroups.map((group, groupIndex) => (
                <section
                  aria-labelledby={`status-group-${groupIndex}`}
                  className="status-group"
                  key={group.name}
                >
                  <h2 id={`status-group-${groupIndex}`}>{group.name}</h2>
                  {group.services.map((item) => {
                    const isCoreApi = item.slug === "core-api";
                    const itemStatus =
                      isCoreApi && refreshError
                        ? "unknown"
                        : item.monitoring_state === "fresh"
                          ? item.status
                          : "unknown";
                    const timeline = isCoreApi
                      ? uptime
                        ? makeNinetyDayTimeline(uptime.points)
                        : null
                      : makeNinetyDayTimeline([]);
                    const unknownDays =
                      timeline?.filter((point) => point.state === "incomplete")
                        .length ?? 90;

                    return (
                      <article className="status-service-row" key={item.slug}>
                        <div className="status-service-heading">
                          <h3>{item.name}</h3>
                          <span
                            aria-atomic="true"
                            className={`status-service-status status-service-status--${itemStatus}`}
                            role="status"
                          >
                            <span
                              aria-hidden="true"
                              className={`status-dot status-dot--${itemStatus}`}
                            />
                            {itemStatus === "unknown"
                              ? "Unknown"
                              : statusNames[itemStatus]}
                          </span>
                        </div>
                        {isCoreApi && historyError ? (
                          <p className="status-empty" role="status">
                            Uptime history is unavailable.
                          </p>
                        ) : timeline ? (
                          <div
                            aria-label={
                              isCoreApi
                                ? `${item.name} availability for the last 90 days. ${unknownDays} days have unknown status.`
                                : `${item.name}: no reliable monitoring data for the last 90 days.`
                            }
                            className="status-uptime-track"
                            role="img"
                          >
                            {timeline.map((point) => (
                              <span
                                aria-hidden="true"
                                className={`status-uptime-segment status-uptime-segment--${point.state === "incomplete" ? "unknown" : point.uptime_percent === 100 ? "operational" : point.uptime_percent !== null && point.uptime_percent > 0 ? "degraded" : "outage"}`}
                                key={point.date}
                                title={pointLabel(point)}
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="status-empty" role="status">
                            Loading uptime history.
                          </p>
                        )}
                        <div className="status-history-labels">
                          <span>90 days ago</span>
                          <span>Today</span>
                        </div>
                      </article>
                    );
                  })}
                </section>
              ))}
            </section>
        </div>
      </main>

      <footer className="public-status-footer">
        <div className="public-status-footer-inner">
          <p>All times shown in UTC</p>
          <Link href="/api/v1/status/summary">Status API</Link>
        </div>
      </footer>
    </div>
  );
}
