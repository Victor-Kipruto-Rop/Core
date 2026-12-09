"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Boxes, Database, FileText, Globe, Radio } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type Connector } from "@/lib/api/client";
import { isConnectorExecutable } from "@/lib/connectors";
import { queryKeys } from "@/lib/query-keys";

const categoryIcons: Record<string, typeof Boxes> = {
  api: Globe,
  database: Database,
  file: FileText,
  document: FileText,
  streaming: Radio,
};

function capabilityLabels(connector: Connector): string[] {
  const { capabilities } = connector;
  const labels = [
    capabilities.test && "Test",
    capabilities.discover && "Discover",
    capabilities.preview && "Preview",
    capabilities.full_refresh && "Full refresh",
    capabilities.incremental && !capabilities.webhooks && "Incremental",
    capabilities.webhooks && "Inbound webhook",
    capabilities.files && "File input",
  ];
  return labels.filter((label): label is string => Boolean(label));
}

export function ConnectorsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const connectorsQuery = useQuery({
    queryKey: queryKeys.connectors,
    queryFn: ({ signal }) => api.connectors(signal),
  });
  const columns = useMemo<ColumnDef<Connector, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Connector",
        cell: ({ row }) => {
          const Icon = categoryIcons[row.original.category] ?? Boxes;
          return (
            <div className="table-primary-cell with-icon">
              <span className="connector-icon">
                <Icon aria-hidden="true" size={16} />
              </span>
              <span>
                <strong>{row.original.name}</strong>
                <small>{row.original.key}</small>
                {row.original.description && (
                  <small>{row.original.description}</small>
                )}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => row.original.category.replaceAll("_", " "),
      },
      { accessorKey: "version", header: "Version" },
      {
        accessorKey: "status",
        header: "Availability",
        cell: ({ row }) => (
          <div className="table-primary-cell">
            <StatusBadge status={row.original.status} />
            <small>
              {isConnectorExecutable(row.original)
                ? "Available for source setup"
                : row.original.status.toLowerCase() === "planned"
                  ? "Planned · not executable"
                  : "Unavailable for source execution"}
            </small>
          </div>
        ),
      },
      {
        id: "capabilities",
        header: "Backend capabilities",
        cell: ({ row }) => {
          const labels = capabilityLabels(row.original);
          return labels.length > 0
            ? labels.join(" · ")
            : "No executable operations";
        },
      },
    ],
    [],
  );
  if (connectorsQuery.isPending)
    return (
      <div className="page-content">
        <LoadingState label="Loading connector registry" />
      </div>
    );
  if (connectorsQuery.isError) {
    return (
      <Page>
        <ErrorState
          error={connectorsQuery.error}
          onRetry={() => void connectorsQuery.refetch()}
        />
      </Page>
    );
  }
  const executableCount = connectorsQuery.data.filter(
    isConnectorExecutable,
  ).length;
  const plannedCount = connectorsQuery.data.filter(
    (connector) => connector.status.toLowerCase() === "planned",
  ).length;
  const unavailableCount =
    connectorsQuery.data.length - executableCount - plannedCount;
  return (
    <Page>
      <PageHeader
        title="Connectors"
        description="The registry reports which source operations each connector can execute."
        actions={
          <Link
            className="button button-primary"
            href={`/w/${encodeURIComponent(workspaceSlug)}/data-sources`}
          >
            Configure a data source
          </Link>
        }
      />
      {connectorsQuery.data.length === 0 ? (
        <EmptyState
          title="No connectors registered"
          description="The API connector registry returned no entries."
        />
      ) : (
        <DataTable
          columns={columns}
          data={connectorsQuery.data}
          emptyDescription="No registered connectors match this search."
          searchPlaceholder="Search registered connectors"
        />
      )}
      <Section
        title="Runtime availability"
        description="Availability and operation labels are derived from the connector registry response."
      >
        <div className="inline-alert info-alert">
          {executableCount} executable{" "}
          {executableCount === 1 ? "connector" : "connectors"} and{" "}
          {plannedCount} planned {plannedCount === 1 ? "entry" : "entries"}.
          Planned entries remain unavailable for source creation.{" "}
          {unavailableCount} other{" "}
          {unavailableCount === 1 ? "entry is" : "entries are"} unavailable.
          Tests, schema discovery, previews and manual sync run from a
          configured workspace source; scheduled orchestration is not part of
          this phase.
        </div>
      </Section>
    </Page>
  );
}
