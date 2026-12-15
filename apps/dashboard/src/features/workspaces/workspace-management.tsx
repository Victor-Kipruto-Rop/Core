"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import {
  api,
  type OrganizationProfile,
  type Workspace,
  type WorkspaceLimits,
} from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function WorkspaceManagement({
  workspace,
  permissions,
}: {
  workspace: Workspace;
  permissions: ReadonlySet<string>;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState(workspace.name);
  const [description, setDescription] = useState(workspace.description ?? "");
  const [organizationName, setOrganizationName] = useState(
    workspace.organization_profile?.organization_name ?? "",
  );
  const [legalName, setLegalName] = useState(
    workspace.organization_profile?.legal_name ?? "",
  );
  const [website, setWebsite] = useState(
    workspace.organization_profile?.website ?? "",
  );
  const [industry, setIndustry] = useState(
    workspace.organization_profile?.industry ?? "",
  );
  const [organizationSize, setOrganizationSize] = useState<
    NonNullable<OrganizationProfile["size"]> | ""
  >(workspace.organization_profile?.size ?? "");
  const [maxMembers, setMaxMembers] = useState("");
  const [embeddingLimit, setEmbeddingLimit] = useState("");
  const [embeddingBudget, setEmbeddingBudget] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [selectedOwner, setSelectedOwner] = useState("");
  const lifecycleQuery = useQuery({
    queryKey: ["workspace", workspace.id, "lifecycle"],
    queryFn: ({ signal }) => api.workspaceLifecycle(workspace.id, signal),
  });
  const canRead =
    workspace.status === "active" && permissions.has("workspace.read");
  const usageQuery = useQuery({
    queryKey: ["workspace", workspace.id, "usage"],
    queryFn: ({ signal }) => api.workspaceUsage(workspace.id, signal),
    enabled: canRead,
  });
  const membersQuery = useQuery({
    queryKey: ["workspace", workspace.id, "members"],
    queryFn: ({ signal }) => api.workspaceMembers(workspace.id, signal),
    enabled: workspace.status === "active" && permissions.has("members.read"),
  });
  const rolesQuery = useQuery({
    queryKey: ["workspace", workspace.id, "roles"],
    queryFn: async ({ signal }) => (await api.roles(workspace.id, signal)).data,
    enabled: canRead,
  });
  useEffect(() => {
    if (usageQuery.data) {
      setMaxMembers(
        usageQuery.data.max_members === null
          ? ""
          : String(usageQuery.data.max_members),
      );
      setEmbeddingLimit(String(usageQuery.data.monthly_embedding_token_limit));
      setEmbeddingBudget(
        String(usageQuery.data.monthly_embedding_budget_micros / 1_000_000),
      );
    }
  }, [usageQuery.data]);
  useEffect(() => {
    setName(workspace.name);
    setDescription(workspace.description ?? "");
    setOrganizationName(
      workspace.organization_profile?.organization_name ?? "",
    );
    setLegalName(workspace.organization_profile?.legal_name ?? "");
    setWebsite(workspace.organization_profile?.website ?? "");
    setIndustry(workspace.organization_profile?.industry ?? "");
    setOrganizationSize(workspace.organization_profile?.size ?? "");
  }, [workspace]);

  const refreshWorkspace = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workspaces"] }),
      queryClient.invalidateQueries({
        queryKey: ["workspace", workspace.id],
      }),
    ]);
  };
  const updateProfileMutation = useMutation({
    mutationFn: () =>
      api.updateWorkspace(workspace.id, {
        name: name.trim(),
        description: description.trim() || null,
        ...(workspace.workspace_type === "organization"
          ? {
              organization_profile: {
                organization_name: organizationName.trim(),
                legal_name: legalName.trim() || null,
                website: website.trim() || null,
                industry: industry.trim() || null,
                size: organizationSize || null,
              },
            }
          : {}),
      }),
    onSuccess: refreshWorkspace,
  });
  const updateLimitsMutation = useMutation({
    mutationFn: () => {
      const current = usageQuery.data;
      if (!current) throw new Error("Workspace usage is unavailable.");
      const parsedLimit = embeddingLimit.trim()
        ? Number(embeddingLimit)
        : current.monthly_embedding_token_limit;
      const parsedBudget = embeddingBudget.trim()
        ? Number(embeddingBudget)
        : current.monthly_embedding_budget_micros / 1_000_000;
      const parsedMemberLimit = maxMembers.trim() ? Number(maxMembers) : null;
      if (
        !Number.isSafeInteger(parsedLimit) ||
        parsedLimit < 1 ||
        (parsedMemberLimit !== null &&
          (!Number.isSafeInteger(parsedMemberLimit) ||
            parsedMemberLimit < 1 ||
            parsedMemberLimit > 10_000)) ||
        !Number.isFinite(parsedBudget) ||
        parsedBudget < 0 ||
        parsedBudget > 1_000_000
      ) {
        throw new Error("Enter valid values for every usage limit.");
      }
      const payload: WorkspaceLimits = {
        max_members: parsedMemberLimit,
        monthly_embedding_token_limit: parsedLimit,
        monthly_embedding_budget_micros: Math.round(parsedBudget * 1_000_000),
      };
      return api.updateWorkspaceLimits(workspace.id, payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace.id, "usage"],
      });
    },
  });
  const memberMutation = useMutation({
    mutationFn: ({
      membershipId,
      role_key,
      status,
    }: {
      membershipId: string;
      role_key?: string;
      status?: "active" | "suspended";
    }) =>
      api.updateWorkspaceMember(workspace.id, membershipId, {
        ...(role_key ? { role_key } : {}),
        ...(status ? { status } : {}),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "members"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "usage"],
        }),
      ]);
    },
  });
  const removeMemberMutation = useMutation({
    mutationFn: (membershipId: string) =>
      api.removeWorkspaceMember(workspace.id, membershipId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "members"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["workspace", workspace.id, "usage"],
        }),
      ]);
    },
  });
  const ownershipMutation = useMutation({
    mutationFn: (membershipId: string) =>
      api.transferWorkspaceOwnership(workspace.id, membershipId),
    onSuccess: async () => {
      setSelectedOwner("");
      await refreshWorkspace();
      await lifecycleQuery.refetch();
    },
  });
  const statusMutation = useMutation({
    mutationFn: (status: "active" | "suspended") =>
      api.updateWorkspaceStatus(workspace.id, status),
    onSuccess: async () => {
      await refreshWorkspace();
      await lifecycleQuery.refetch();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: () => api.deleteWorkspace(workspace.id, deleteConfirmation),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      router.replace("/");
    },
  });

  if (lifecycleQuery.isPending) {
    return <LoadingState label="Loading workspace controls" />;
  }
  if (lifecycleQuery.isError) {
    return (
      <ErrorState
        error={lifecycleQuery.error}
        title="Workspace management unavailable"
        onRetry={() => void lifecycleQuery.refetch()}
      />
    );
  }
  const isOwner = lifecycleQuery.data.is_owner;
  const canUpdate = permissions.has("workspace.update");
  const canManageMembers = permissions.has("members.update");
  const canRemoveMembers = permissions.has("members.remove");
  const errors = [
    updateProfileMutation.error,
    updateLimitsMutation.error,
    memberMutation.error,
    removeMemberMutation.error,
    ownershipMutation.error,
    statusMutation.error,
    deleteMutation.error,
  ].filter((error): error is Error => error instanceof Error);

  return (
    <div className="workspace-management">
      {workspace.status !== "active" && (
        <div className="inline-alert info-alert" role="status">
          This workspace is suspended. Workspace operations are paused; an owner
          can reactivate it here.
        </div>
      )}
      {errors.map((error, index) => (
        <div className="inline-alert error-alert" key={index} role="alert">
          {errorMessage(error)}
        </div>
      ))}
      {(canUpdate || isOwner) && (
        <Section
          title={
            workspace.workspace_type === "organization"
              ? "Organization profile"
              : "Workspace profile"
          }
          description="Manage the profile shown to workspace members."
        >
          <form
            className="workspace-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              updateProfileMutation.mutate();
            }}
          >
            <label className="form-field">
              <span>Workspace name</span>
              <input
                maxLength={100}
                minLength={2}
                onChange={(event) => setName(event.target.value)}
                required
                value={name}
              />
            </label>
            <label className="form-field">
              <span>Description</span>
              <textarea
                maxLength={1000}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                value={description}
              />
            </label>
            {workspace.workspace_type === "organization" && (
              <>
                <label className="form-field">
                  <span>Organization name</span>
                  <input
                    maxLength={200}
                    minLength={2}
                    onChange={(event) =>
                      setOrganizationName(event.target.value)
                    }
                    required
                    value={organizationName}
                  />
                </label>
                <label className="form-field">
                  <span>Legal name</span>
                  <input
                    maxLength={200}
                    onChange={(event) => setLegalName(event.target.value)}
                    value={legalName}
                  />
                </label>
                <label className="form-field">
                  <span>Website</span>
                  <input
                    maxLength={500}
                    onChange={(event) => setWebsite(event.target.value)}
                    type="url"
                    value={website}
                  />
                </label>
                <label className="form-field">
                  <span>Industry</span>
                  <input
                    maxLength={100}
                    onChange={(event) => setIndustry(event.target.value)}
                    value={industry}
                  />
                </label>
                <label className="form-field">
                  <span>Organization size</span>
                  <select
                    onChange={(event) =>
                      setOrganizationSize(
                        event.target.value as
                          | NonNullable<OrganizationProfile["size"]>
                          | "",
                      )
                    }
                    value={organizationSize}
                  >
                    <option value="">Not specified</option>
                    <option value="1-10">1–10 employees</option>
                    <option value="11-50">11–50 employees</option>
                    <option value="51-200">51–200 employees</option>
                    <option value="201-1000">201–1,000 employees</option>
                    <option value="1000+">1,000+ employees</option>
                  </select>
                </label>
              </>
            )}
            <button
              className="button button-primary"
              disabled={
                updateProfileMutation.isPending ||
                workspace.status !== "active" ||
                !canUpdate
              }
              type="submit"
            >
              {updateProfileMutation.isPending ? "Saving…" : "Save profile"}
            </button>
          </form>
        </Section>
      )}
      {canRead && (
        <Section
          title="Workspace usage and limits"
          description="Current monthly usage and enforced workspace allowances."
        >
          {usageQuery.isPending ? (
            <LoadingState label="Loading workspace usage" />
          ) : usageQuery.isError ? (
            <ErrorState
              error={usageQuery.error}
              onRetry={() => void usageQuery.refetch()}
            />
          ) : (
            <>
              <dl className="workspace-usage-list">
                <div>
                  <dt>Member seats reserved</dt>
                  <dd>
                    {usageQuery.data.active_members +
                      usageQuery.data.pending_invitations}{" "}
                    / {usageQuery.data.max_members ?? "Unlimited"}
                  </dd>
                </div>
                <div>
                  <dt>Pending invitations</dt>
                  <dd>{usageQuery.data.pending_invitations}</dd>
                </div>
                <div>
                  <dt>Data sources</dt>
                  <dd>{usageQuery.data.data_sources}</dd>
                </div>
                <div>
                  <dt>Pipelines</dt>
                  <dd>{usageQuery.data.pipelines}</dd>
                </div>
                <div>
                  <dt>Datasets</dt>
                  <dd>{usageQuery.data.datasets}</dd>
                </div>
                <div>
                  <dt>Embedding tokens this month</dt>
                  <dd>
                    {usageQuery.data.embedding_tokens_this_month.toLocaleString()}{" "}
                    /{" "}
                    {usageQuery.data.monthly_embedding_token_limit.toLocaleString()}
                  </dd>
                </div>
                <div>
                  <dt>Embedding budget used</dt>
                  <dd>
                    $
                    {(
                      usageQuery.data.embedding_cost_micros_this_month /
                      1_000_000
                    ).toFixed(2)}{" "}
                    / $
                    {(
                      usageQuery.data.monthly_embedding_budget_micros /
                      1_000_000
                    ).toFixed(2)}
                  </dd>
                </div>
              </dl>
              {isOwner && (
                <form
                  className="workspace-form"
                  onSubmit={(event: FormEvent) => {
                    event.preventDefault();
                    updateLimitsMutation.mutate();
                  }}
                >
                  <label className="form-field">
                    <span>Maximum active members (blank means unlimited)</span>
                    <input
                      min={
                        usageQuery.data.active_members +
                        usageQuery.data.pending_invitations
                      }
                      max={10_000}
                      onChange={(event) => setMaxMembers(event.target.value)}
                      step={1}
                      type="number"
                      value={maxMembers}
                    />
                  </label>
                  <label className="form-field">
                    <span>Monthly embedding token limit</span>
                    <input
                      min={1}
                      max={1_000_000_000_000}
                      onChange={(event) =>
                        setEmbeddingLimit(event.target.value)
                      }
                      required
                      type="number"
                      value={embeddingLimit}
                    />
                  </label>
                  <label className="form-field">
                    <span>Monthly embedding budget (USD)</span>
                    <input
                      min={0}
                      max={1_000_000}
                      onChange={(event) =>
                        setEmbeddingBudget(event.target.value)
                      }
                      required
                      step="0.01"
                      type="number"
                      value={embeddingBudget}
                    />
                  </label>
                  <button
                    className="button button-primary"
                    disabled={updateLimitsMutation.isPending}
                    type="submit"
                  >
                    {updateLimitsMutation.isPending ? "Saving…" : "Save limits"}
                  </button>
                </form>
              )}
            </>
          )}
        </Section>
      )}
      {workspace.status === "active" && permissions.has("members.read") && (
        <Section
          title="Workspace members"
          description="Manage member roles and access to this workspace."
        >
          {membersQuery.isPending || rolesQuery.isPending ? (
            <LoadingState label="Loading workspace members" />
          ) : membersQuery.isError || rolesQuery.isError ? (
            <ErrorState
              error={membersQuery.error ?? rolesQuery.error}
              onRetry={() => {
                void membersQuery.refetch();
                void rolesQuery.refetch();
              }}
            />
          ) : membersQuery.data.length === 0 ? (
            <EmptyState
              title="No workspace members"
              description="Workspace owners are listed here after the API refreshes."
            />
          ) : (
            <div className="settings-session-list">
              <ul>
                {membersQuery.data.map((member) => (
                  <li key={member.id}>
                    <div className="settings-session-details">
                      <strong>{member.display_name}</strong>
                      <span>{member.email}</span>
                      <span>
                        {member.role_key} · {member.status}
                      </span>
                      <span>
                        Joined {new Date(member.joined_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="form-actions">
                      {canManageMembers && (
                        <select
                          aria-label={`Role for ${member.display_name}`}
                          disabled={memberMutation.isPending}
                          onChange={(event) =>
                            memberMutation.mutate({
                              membershipId: member.id,
                              role_key: event.target.value,
                            })
                          }
                          value={member.role_key}
                        >
                          {rolesQuery.data
                            .filter((role) => isOwner || role.key !== "owner")
                            .map((role) => (
                              <option key={role.key} value={role.key}>
                                {role.name}
                              </option>
                            ))}
                        </select>
                      )}
                      {canManageMembers && member.status !== "removed" && (
                        <button
                          className="button button-secondary"
                          disabled={memberMutation.isPending}
                          onClick={() =>
                            memberMutation.mutate({
                              membershipId: member.id,
                              status:
                                member.status === "suspended"
                                  ? "active"
                                  : "suspended",
                            })
                          }
                          type="button"
                        >
                          {member.status === "suspended"
                            ? "Restore"
                            : "Suspend"}
                        </button>
                      )}
                      {canRemoveMembers && (
                        <button
                          className="button button-secondary"
                          disabled={removeMemberMutation.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remove ${member.display_name} from this workspace?`,
                              )
                            ) {
                              removeMemberMutation.mutate(member.id);
                            }
                          }}
                          type="button"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {isOwner && (
            <form
              className="workspace-form"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                if (
                  selectedOwner &&
                  window.confirm(
                    "Transfer ownership? Your role will become administrator.",
                  )
                ) {
                  ownershipMutation.mutate(selectedOwner);
                }
              }}
            >
              <label className="form-field">
                <span>Transfer ownership</span>
                <select
                  onChange={(event) => setSelectedOwner(event.target.value)}
                  value={selectedOwner}
                >
                  <option value="">Choose an active member</option>
                  {membersQuery.data
                    ?.filter(
                      (member) =>
                        member.role_key !== "owner" &&
                        member.status === "active" &&
                        member.suspended_at === null,
                    )
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.display_name} · {member.email}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="button button-secondary"
                disabled={!selectedOwner || ownershipMutation.isPending}
                type="submit"
              >
                {ownershipMutation.isPending
                  ? "Transferring…"
                  : "Transfer ownership"}
              </button>
            </form>
          )}
        </Section>
      )}
      <Section
        title="Workspace activity"
        description="Review member, invitation, settings, and resource events."
      >
        {permissions.has("audit_logs.read") ? (
          <a
            className="button button-secondary"
            href={`/w/${encodeURIComponent(workspace.slug)}/audit-logs`}
          >
            View activity history
          </a>
        ) : (
          <p className="settings-copy">
            Activity history requires the workspace audit-log permission.
          </p>
        )}
      </Section>
      {isOwner && (
        <Section
          title="Workspace lifecycle"
          description="Pause access or permanently remove this workspace."
        >
          <div className="form-actions">
            <button
              className="button button-secondary"
              disabled={statusMutation.isPending}
              onClick={() => {
                const nextStatus =
                  lifecycleQuery.data.status === "active"
                    ? "suspended"
                    : "active";
                if (
                  nextStatus === "active" ||
                  window.confirm(
                    "Suspend this workspace? All member access will be paused until an owner reactivates it.",
                  )
                ) {
                  statusMutation.mutate(nextStatus);
                }
              }}
              type="button"
            >
              {lifecycleQuery.data.status === "active"
                ? "Suspend workspace"
                : "Reactivate workspace"}
            </button>
          </div>
          <form
            className="workspace-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (
                window.confirm(
                  "Delete this workspace? Its data will be retained for recovery and audit.",
                )
              ) {
                deleteMutation.mutate();
              }
            }}
          >
            <label className="form-field">
              <span>Type {workspace.slug} to delete the workspace</span>
              <input
                autoComplete="off"
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                value={deleteConfirmation}
              />
            </label>
            <button
              className="button button-secondary"
              disabled={
                deleteConfirmation !== workspace.slug ||
                deleteMutation.isPending
              }
              type="submit"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete workspace"}
            </button>
          </form>
        </Section>
      )}
    </div>
  );
}
