import type { Metadata } from "next";
import { MonitoringPage } from "@/features/monitoring/monitoring-page";

export const metadata: Metadata = { title: "Platform monitoring" };

export default function PlatformMonitoring() {
  return <MonitoringPage section="infrastructure" workspaceSlug="" />;
}
