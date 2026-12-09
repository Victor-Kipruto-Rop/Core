import { getApiBaseUrl } from "@/lib/env";
import type {
  HealthResponse,
  ReadinessResponse,
  VersionResponse,
} from "@/types/api";

async function getJson<T>(
  path: string,
  acceptedStatuses: number[] = [],
): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new Error(`Backend request failed with HTTP ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  health: () => getJson<HealthResponse>("/health"),
  ready: () => getJson<ReadinessResponse>("/health/ready", [503]),
  version: () => getJson<VersionResponse>("/api/v1/version"),
};
