import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Platform monitoring" };

export default async function PlatformMonitoring() {
  await requireDashboardSession("/platform/monitoring");

  return <MonitoringPage section="infrastructure" workspaceSlug="" />;
}
