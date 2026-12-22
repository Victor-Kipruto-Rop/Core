import { expect, it } from "vitest";
import { serviceEvidence } from "./workspace-services";
import type { MonitoringServices } from "@/lib/api/client";

it("never presents a stale, missing or data-source check timestamp as a pass", () => {
  const snapshot: MonitoringServices = {
    observed_at: "2026-12-22T10:00:00Z",
    stale_after_seconds: 3600,
    services: [],
  };
  const service = {
    id: "s",
    name: "Storage",
    kind: "storage_connection" as const,
    last_checked_at: "2026-12-22T09:59:00Z",
    last_success_at: null,
    lifecycle_status: "active",
    health: "healthy",
  };
  expect(serviceEvidence(service, snapshot).label).toBe("Passed last check");
  expect(
    serviceEvidence({ ...service, last_checked_at: null }, snapshot).label,
  ).toBe("Not checked");
  expect(
    serviceEvidence(
      { ...service, last_checked_at: "2026-12-22T08:59:00Z" },
      snapshot,
    ).label,
  ).toBe("Stale check");
  expect(
    serviceEvidence(
      { ...service, last_checked_at: "2026-12-22T11:00:00Z" },
      snapshot,
    ).label,
  ).toBe("Invalid check time");
  expect(
    serviceEvidence({ ...service, kind: "data_source" }, snapshot).label,
  ).toBe("Checked, result unavailable");
  expect(
    serviceEvidence({ ...service, health: "unhealthy" }, snapshot).label,
  ).toBe("Failed last check");
});
