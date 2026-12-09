"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

export function DatasetDetailsPage({
  workspaceSlug,
  datasetId,
}: {
  workspaceSlug: string;
  datasetId: string;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const datasetQuery = useQuery({
    queryKey: queryKeys.dataset(workspace?.id ?? workspaceSlug, datasetId),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.dataset(workspace.id, datasetId, signal)).data;
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const versionsQuery = useQuery({
    queryKey: queryKeys.datasetVersions(
      workspace?.id ?? workspaceSlug,
      datasetId,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.datasetVersions(workspace.id, datasetId, signal);
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  if (datasetQuery.isPending || versionsQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading dataset details" />
      </Page>
    );
  if (datasetQuery.isError)
    return (
      <Page>
        <ErrorState
          error={datasetQuery.error}
          onRetry={() => void datasetQuery.refetch()}
        />
      </Page>
    );
  if (versionsQuery.isError)
    return (
      <Page>
        <ErrorState
          error={versionsQuery.error}
          onRetry={() => void versionsQuery.refetch()}
        />
      </Page>
    );
  const dataset = datasetQuery.data;
  return (
    <Page>
      <PageHeader
        title={dataset.name}
        description={
          dataset.description || "Dataset metadata and registered versions."
        }
      />
      <div className="detail-grid">
        <div className="detail-card">
          <span>Status</span>
          <StatusBadge status={dataset.status} />
        </div>
        <div className="detail-card">
          <span>Type</span>
          <strong>{dataset.dataset_type}</strong>
        </div>
        <div className="detail-card">
          <span>Storage layer</span>
          <strong>{dataset.storage_layer}</strong>
        </div>
        <div className="detail-card">
          <span>Classification</span>
          <strong>{dataset.classification || "Unavailable"}</strong>
        </div>
        <div className="detail-card">
          <span>Records</span>
          <strong>{formatCount(dataset.record_count)}</strong>
        </div>
        <div className="detail-card">
          <span>Size</span>
          <strong>{formatBytes(dataset.size_bytes)}</strong>
        </div>
        <div className="detail-card">
          <span>Created</span>
          <strong>{formatDate(dataset.created_at)}</strong>
        </div>
        <div className="detail-card">
          <span>Updated</span>
          <strong>{formatDate(dataset.updated_at)}</strong>
        </div>
      </div>
      <Section
        title="Schema"
        description="Schema as stored in dataset metadata. Sensitive storage paths are not returned."
      >
        {Object.keys(dataset.schema_definition ?? {}).length === 0 ? (
          <EmptyState
            title="No schema recorded"
            description="This dataset has no schema metadata."
          />
        ) : (
          <pre className="json-viewer">
            <code>{JSON.stringify(dataset.schema_definition, null, 2)}</code>
          </pre>
        )}
      </Section>
      <Section title="Version history">
        {versionsQuery.data.length === 0 ? (
          <EmptyState
            title="No versions registered"
            description="There are no dataset versions to display."
          />
        ) : (
          <div className="activity-list">
            {versionsQuery.data.map((version) => (
              <div className="activity-row" key={version.id}>
                <div className="activity-main">
                  <strong>Version {version.version_number}</strong>
                  <span>
                    {formatDate(version.created_at)} · checksum{" "}
                    {version.checksum?.slice(0, 12) ?? "Unavailable"}
                  </span>
                </div>
                <span className="numeric-value">
                  {formatCount(version.record_count)} records ·{" "}
                  {formatBytes(version.size_bytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </Page>
  );
}
