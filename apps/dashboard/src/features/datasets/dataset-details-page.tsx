"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type Dataset,
  type DatasetClassification,
} from "@/lib/api/client";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";

const catalogMetadataSchema = z.object({
  description: z
    .string()
    .max(1000, "Description must be at most 1000 characters."),
  businessDomain: z.string().max(255, "Domain must be at most 255 characters."),
  catalogTags: z.string().superRefine((value, context) => {
    const tags = value
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (tags.length > 50 || tags.some((tag) => tag.length > 64)) {
      context.addIssue({
        code: "custom",
        message: "Enter up to 50 tags, with no tag longer than 64 characters.",
      });
    }
  }),
  classification: z.enum(["public", "internal", "confidential", "restricted"]),
});

type CatalogMetadataValues = z.infer<typeof catalogMetadataSchema>;

function DatasetCatalogMetadata({
  workspaceId,
  dataset,
}: {
  workspaceId: string;
  dataset: Dataset;
}) {
  const queryClient = useQueryClient();
  const form = useForm<CatalogMetadataValues>({
    resolver: zodResolver(catalogMetadataSchema),
    defaultValues: {
      description: dataset.description ?? "",
      businessDomain: dataset.business_domain ?? "",
      catalogTags: dataset.catalog_tags.join(", "),
      classification:
        dataset.classification === "public" ||
        dataset.classification === "confidential" ||
        dataset.classification === "restricted"
          ? dataset.classification
          : "internal",
    },
  });
  const { reset } = form;
  useEffect(() => {
    reset({
      description: dataset.description ?? "",
      businessDomain: dataset.business_domain ?? "",
      catalogTags: dataset.catalog_tags.join(", "),
      classification:
        dataset.classification === "public" ||
        dataset.classification === "confidential" ||
        dataset.classification === "restricted"
          ? dataset.classification
          : "internal",
    });
  }, [dataset, reset]);

  const updateMutation = useMutation({
    mutationFn: (values: CatalogMetadataValues) =>
      api.updateDatasetCatalog(workspaceId, dataset.id, {
        description: values.description.trim() || null,
        business_domain: values.businessDomain.trim() || null,
        catalog_tags: values.catalogTags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        classification: values.classification,
      }),
    onSuccess: async () => {
      notify.success("Catalog metadata updated.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.dataset(workspaceId, dataset.id),
      });
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "datasets"],
      });
    },
    onError: (error) => notify.fromError(error),
  });

  return (
    <Section
      title="Catalog metadata"
      description="Describe this dataset for discovery. Tags are comma-separated."
    >
      <form
        className="form-stack"
        noValidate
        onSubmit={form.handleSubmit((values) => updateMutation.mutate(values))}
      >
        <label className="form-field">
          <span>Description</span>
          <textarea rows={3} {...form.register("description")} />
          {form.formState.errors.description && (
            <small role="alert">
              {form.formState.errors.description.message}
            </small>
          )}
        </label>
        <label className="form-field">
          <span>Business domain</span>
          <input {...form.register("businessDomain")} />
          {form.formState.errors.businessDomain && (
            <small role="alert">
              {form.formState.errors.businessDomain.message}
            </small>
          )}
        </label>
        <label className="form-field">
          <span>Tags</span>
          <input
            aria-describedby="dataset-catalog-tags-hint"
            {...form.register("catalogTags")}
          />
          <small id="dataset-catalog-tags-hint">
            Up to 50 tags; each tag can contain up to 64 characters.
          </small>
          {form.formState.errors.catalogTags && (
            <small role="alert">
              {form.formState.errors.catalogTags.message}
            </small>
          )}
        </label>
        <label className="form-field">
          <span>Classification</span>
          <select {...form.register("classification")}>
            <option value="public">Public</option>
            <option value="internal">Internal</option>
            <option value="confidential">Confidential</option>
            <option value="restricted">Restricted</option>
          </select>
        </label>
        {updateMutation.isError && (
          <p role="alert">{updateMutation.error.message}</p>
        )}
        {updateMutation.isSuccess && (
          <p role="status">Catalog metadata saved.</p>
        )}
        <div className="form-actions">
          <button
            className="button button-primary"
            disabled={updateMutation.isPending}
            type="submit"
          >
            {updateMutation.isPending ? "Saving…" : "Save metadata"}
          </button>
        </div>
      </form>
    </Section>
  );
}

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
  const lineageQuery = useQuery({
    queryKey: queryKeys.datasetLineage(
      workspace?.id ?? workspaceSlug,
      datasetId,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.datasetLineage(workspace.id, datasetId, signal);
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const classificationsQuery = useQuery({
    queryKey: queryKeys.datasetFieldClassifications(
      workspace?.id ?? workspaceSlug,
      datasetId,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.fieldClassifications(workspace.id, datasetId, signal);
    },
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const queryClient = useQueryClient();
  const classificationMutation = useMutation({
    mutationFn: ({
      fieldName,
      classification,
    }: {
      fieldName: string;
      classification: DatasetClassification;
    }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.updateFieldClassification(
        workspace.id,
        datasetId,
        fieldName,
        classification,
      );
    },
    onSuccess: async () => {
      notify.success("Field classification reviewed.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.datasetFieldClassifications(
          workspace?.id ?? workspaceSlug,
          datasetId,
        ),
      });
    },
    onError: (error) => notify.fromError(error),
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
  const profileSummary = versionsQuery.data[0]?.profile_summary ?? null;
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
      <Section
        title="Latest profile"
        description="Version-specific field counts and observed types. Field-name matches are suggestions only; no match does not mean safe. Record values are not included."
      >
        {profileSummary === null ? (
          <EmptyState
            title="No profile available"
            description="A profile is recorded when a dataset version is produced by processing."
          />
        ) : (
          <>
            <div className="detail-grid">
              <div className="detail-card">
                <span>Profiled records</span>
                <strong>{formatCount(profileSummary.record_count)}</strong>
              </div>
              <div className="detail-card">
                <span>Columns</span>
                <strong>{formatCount(profileSummary.column_count)}</strong>
              </div>
            </div>
            {profileSummary.columns.length === 0 ? (
              <EmptyState
                title="No columns profiled"
                description="This dataset version contains no valid records with fields."
              />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Column</th>
                      <th scope="col">Observed types</th>
                      <th scope="col">Missing</th>
                      <th scope="col">Null</th>
                      <th scope="col">Non-null</th>
                      <th scope="col">Classification review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profileSummary.columns.map((column) => (
                      <tr key={column.name}>
                        <th scope="row">{column.name}</th>
                        <td>{column.observed_types.join(", ") || "None"}</td>
                        <td>{formatCount(column.missing_count)}</td>
                        <td>{formatCount(column.null_count)}</td>
                        <td>{formatCount(column.non_null_count)}</td>
                        <td>
                          {column.classification_review_required
                            ? `${column.suggested_classification}: ${column.classification_reason}`
                            : "No match"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Section>
      <Section
        title="Field classifications"
        description="Suggestions use field names only and require review. No suggestion does not mean a field is safe."
      >
        {classificationsQuery.isPending ? (
          <LoadingState label="Loading field classifications" />
        ) : classificationsQuery.isError ? (
          <ErrorState
            error={classificationsQuery.error}
            onRetry={() => void classificationsQuery.refetch()}
          />
        ) : classificationsQuery.data.length === 0 ? (
          <EmptyState
            title="No fields to classify"
            description="Field classifications are available after a schema is recorded."
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Suggestion</th>
                  <th scope="col">Reviewed classification</th>
                  <th scope="col">Review</th>
                </tr>
              </thead>
              <tbody>
                {classificationsQuery.data.map((field) => (
                  <tr key={field.field_name}>
                    <th scope="row">{field.field_name}</th>
                    <td>
                      {field.suggested_classification
                        ? `${field.suggested_classification}: ${field.suggestion_reason}`
                        : "No name-based suggestion"}
                    </td>
                    <td>
                      {field.reviewed ? field.classification : "Not reviewed"}
                    </td>
                    <td>
                      {permissions.has("datasets.update") ? (
                        <label className="form-field">
                          <span className="sr-only">
                            Classification for {field.field_name}
                          </span>
                          <select
                            aria-label={`Classification for ${field.field_name}`}
                            value={field.classification ?? ""}
                            disabled={classificationMutation.isPending}
                            onChange={(event) => {
                              const classification = event.currentTarget.value;
                              if (isDatasetClassification(classification)) {
                                classificationMutation.mutate({
                                  fieldName: field.field_name,
                                  classification,
                                });
                              }
                            }}
                          >
                            <option value="">Choose classification</option>
                            <option value="public">Public</option>
                            <option value="internal">Internal</option>
                            <option value="confidential">Confidential</option>
                            <option value="restricted">Restricted</option>
                          </select>
                        </label>
                      ) : (
                        "Read only"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section
        id="lineage"
        title="Lineage"
        description="Recorded source and execution relationships for this dataset. Unavailable links are not inferred."
      >
        {lineageQuery.isPending ? (
          <LoadingState label="Loading dataset lineage" />
        ) : lineageQuery.isError ? (
          <ErrorState
            error={lineageQuery.error}
            onRetry={() => void lineageQuery.refetch()}
          />
        ) : lineageQuery.data.nodes.length <= 1 ? (
          <EmptyState
            title="No lineage recorded"
            description="Lineage appears when a source or execution is linked to a dataset version."
          />
        ) : (
          <>
            <ul className="activity-list">
              {lineageQuery.data.edges.map((edge) => {
                const source = lineageQuery.data.nodes.find(
                  (node) => node.id === edge.source,
                );
                const target = lineageQuery.data.nodes.find(
                  (node) => node.id === edge.target,
                );
                return (
                  <li
                    className="activity-row"
                    key={`${edge.source}-${edge.target}-${edge.type}`}
                  >
                    <div className="activity-main">
                      <strong>
                        {source?.label ?? "Unknown resource"}{" "}
                        {edge.type.replaceAll("_", " ")}{" "}
                        {target?.label ?? "Unknown resource"}
                      </strong>
                      <span>
                        {source?.type ?? "resource"} to{" "}
                        {target?.type ?? "resource"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
            {lineageQuery.data.truncated && (
              <p role="status">
                Showing the latest 100 processing runs and versions.
              </p>
            )}
          </>
        )}
      </Section>
      {permissions.has("datasets.update") && (
        <DatasetCatalogMetadata workspaceId={workspace.id} dataset={dataset} />
      )}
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

function isDatasetClassification(
  value: string,
): value is DatasetClassification {
  return (
    value === "public" ||
    value === "internal" ||
    value === "confidential" ||
    value === "restricted"
  );
}
