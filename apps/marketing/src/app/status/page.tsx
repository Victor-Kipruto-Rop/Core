import { StatusLive } from "@/components/status-live";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "System status",
  "Live, Prometheus-backed availability for Core services currently connected to public monitoring.",
  "/status",
);

export default function StatusPage() {
  return <StatusLive />;
}
