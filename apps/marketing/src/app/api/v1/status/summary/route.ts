import { proxyStatusRequest } from "@/lib/status-proxy";

export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return proxyStatusRequest("/api/v1/status/summary", "24h");
}
