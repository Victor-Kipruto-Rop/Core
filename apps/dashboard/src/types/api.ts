export interface HealthResponse {
  status: string;
  service: string;
  environment: string;
  timestamp: string;
}

export interface DependencyStatus {
  name: string;
  status: string;
  detail: string | null;
}

export interface ReadinessResponse {
  status: string;
  dependencies: DependencyStatus[];
}

export interface VersionResponse {
  name: string;
  version: string;
  environment: string;
}
