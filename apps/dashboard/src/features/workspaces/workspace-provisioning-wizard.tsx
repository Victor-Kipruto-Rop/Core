"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  api,
  type OrganizationProfile,
  type Project,
  type Workspace,
  type WorkspaceOnboardingState,
} from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { queryKeys } from "@/lib/query-keys";
import { WorkspaceAIStep } from "./workspace-ai-step";
import {
  workspaceSourceSetupPath,
  workspaceOverviewPath,
} from "./workspace-entry-paths";

type InfrastructureProvider = "minio" | "aws_s3" | "cloudflare_r2";
type SetupStep =
  | "ai"
  | "profile"
  | "preferences"
  | "team"
  | "project"
  | "infrastructure"
  | "source"
  | "destination"
  | "pipeline"
  | "review";

type OnboardingConfig = {
  infrastructure_provider?: InfrastructureProvider;
  destination_skipped?: boolean;
  pipeline_skipped?: boolean;
};

const setupSteps: { id: SetupStep; label: string }[] = [
  { id: "ai", label: "Connect AI provider" },
  { id: "profile", label: "Workspace" },
  { id: "preferences", label: "Preferences" },
  { id: "team", label: "Invite team" },
  { id: "project", label: "First project" },
  { id: "infrastructure", label: "Infrastructure" },
  { id: "source", label: "Connect data source" },
  { id: "destination", label: "Destination" },
  { id: "pipeline", label: "First pipeline" },
  { id: "review", label: "Review" },
];

function readOnboardingConfig(
  settings: Record<string, unknown>,
): OnboardingConfig {
  const raw = settings.onboarding;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const provider = value.infrastructure_provider;
  return {
    ...(provider === "minio" ||
    provider === "aws_s3" ||
    provider === "cloudflare_r2"
      ? { infrastructure_provider: provider }
      : {}),
    ...(typeof value.destination_skipped === "boolean"
      ? { destination_skipped: value.destination_skipped }
      : {}),
    ...(typeof value.pipeline_skipped === "boolean"
      ? { pipeline_skipped: value.pipeline_skipped }
      : {}),
  };
}

function isInfrastructureProvider(
  value: string,
): value is InfrastructureProvider {
  return value === "minio" || value === "aws_s3" || value === "cloudflare_r2";
}

function isOrganizationSize(
  value: string,
): value is NonNullable<OrganizationProfile["size"]> {
  return ["1-10", "11-50", "51-200", "201-1000", "1000+"].includes(value);
}

function firstIncompleteStep(
  state: WorkspaceOnboardingState,
  config: OnboardingConfig,
  profileComplete: boolean,
  hasProject: boolean,
  hasDestination: boolean,
  hasPipeline: boolean,
): SetupStep {
  if (
    state.ai_connection_enabled &&
    !state.ai_connection &&
    !state.preferences_completed
  )
    return "ai";
  if (!profileComplete) return "profile";
  if (!state.preferences_completed) return "preferences";
  if (state.team_status === "not_started") return "team";
  if (!hasProject) return "project";
  if (!config.infrastructure_provider) return "infrastructure";
  if (
    state.source_status === "not_started" ||
    state.source_status === "pending"
  ) {
    return "source";
  }
  if (!hasDestination && !config.destination_skipped) return "destination";
  if (!hasPipeline && !config.pipeline_skipped) return "pipeline";
  return "review";
}

function isSourceComplete(state: WorkspaceOnboardingState): boolean {
  return ["connected", "skipped"].includes(state.source_status);
}

function isProfileComplete(workspace: Workspace): boolean {
  return (
    workspace.workspace_type !== "organization" ||
    (workspace.organization_profile?.organization_name.trim().length ?? 0) >= 2
  );
}

function projectFromList(projects: Project[] | undefined): Project | undefined {
  return projects?.[0];
}

export function WorkspaceProvisioningWizard({
  slug,
  workspace,
}: {
  slug: string;
  workspace: Workspace;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const workspaceId = workspace.id;
  const workspaceName = workspace.name;
  const workspaceDescription = workspace.description;
  const onboardingKey = queryKeys.workspaceOnboarding(workspaceId);
  const setupQuery = useQuery({
    queryKey: onboardingKey,
    queryFn: async ({ signal }) =>
      (await api.workspaceOnboarding(workspaceId, signal)).data,
  });
  const [selectedStep, setSelectedStep] = useState<SetupStep>();
  const [defaultSyncMode, setDefaultSyncMode] = useState<
    "full_refresh" | "incremental" | "streaming"
  >("full_refresh");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [inviteDelivery, setInviteDelivery] = useState<
    "sent" | "failed" | undefined
  >();
  const [config, setConfig] = useState<OnboardingConfig>(() =>
    readOnboardingConfig(workspace.settings),
  );
  const [organizationProfile, setOrganizationProfile] =
    useState<OrganizationProfile>(() => ({
      organization_name:
        workspace.organization_profile?.organization_name ?? "",
      legal_name: workspace.organization_profile?.legal_name ?? "",
      website: workspace.organization_profile?.website ?? "",
      industry: workspace.organization_profile?.industry ?? "",
      size: workspace.organization_profile?.size ?? null,
    }));
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [infrastructureProvider, setInfrastructureProvider] =
    useState<InfrastructureProvider>(
      () => config.infrastructure_provider ?? "minio",
    );
  const state = setupQuery.data;
  const savedSyncMode = state?.preferences.default_sync_mode;
  const projectsQuery = useQuery({
    queryKey: ["workspace", workspaceId, "projects"],
    queryFn: ({ signal }) => api.projects(workspaceId, signal),
  });
  const destinationsQuery = useQuery({
    queryKey: queryKeys.storageConnections(workspaceId),
    queryFn: ({ signal }) => api.storageConnections(workspaceId, signal),
  });
  const pipelinesQuery = useQuery({
    queryKey: queryKeys.pipelines(workspaceId, 1, ""),
    queryFn: ({ signal }) => api.pipelines(workspaceId, { page: 1, signal }),
  });
  const savedProject = projectFromList(projectsQuery.data);
  const hasDestination = (destinationsQuery.data?.length ?? 0) > 0;
  const hasPipeline = (pipelinesQuery.data?.pagination.total_items ?? 0) > 0;
  const step =
    selectedStep ??
    (state
      ? firstIncompleteStep(
          state,
          config,
          isProfileComplete(workspace),
          Boolean(savedProject),
          hasDestination,
          hasPipeline,
        )
      : "preferences");

  useEffect(() => {
    if (savedSyncMode) setDefaultSyncMode(savedSyncMode);
  }, [savedSyncMode]);

  const rolesQuery = useQuery({
    queryKey: ["workspace", workspaceId, "roles"],
    queryFn: async ({ signal }) => (await api.roles(workspaceId, signal)).data,
    enabled: step === "team",
  });
  const invitationsQuery = useQuery({
    queryKey: ["workspace", workspaceId, "invitations"],
    queryFn: ({ signal }) => api.invitations(workspaceId, signal),
    enabled: step === "team",
  });
  const readinessQuery = useQuery({
    queryKey: queryKeys.workspaceReadiness(workspaceId),
    queryFn: async ({ signal }) =>
      (await api.workspaceOnboardingReadiness(workspaceId, signal)).data,
    enabled: step === "review",
  });
  const settingsMutation = useMutation({
    mutationFn: (variables: {
      config: OnboardingConfig;
      nextStep?: SetupStep;
    }) =>
      api.updateWorkspace(workspaceId, {
        settings: { ...workspace.settings, onboarding: variables.config },
      }),
    onSuccess: async (response, variables) => {
      setConfig(readOnboardingConfig(response.data.settings));
      queryClient.setQueryData(queryKeys.workspace(workspaceId), response.data);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      if (variables.nextStep) setSelectedStep(variables.nextStep);
    },
  });
  const profileMutation = useMutation({
    mutationFn: () => {
      const name = organizationProfile.organization_name.trim();
      if (name.length < 2) {
        throw new Error("Enter an organization name.");
      }
      return api.updateWorkspace(workspaceId, {
        organization_profile: {
          ...organizationProfile,
          organization_name: name,
          legal_name: organizationProfile.legal_name?.trim() || null,
          website: organizationProfile.website?.trim() || null,
          industry: organizationProfile.industry?.trim() || null,
        },
      });
    },
    onSuccess: async (response) => {
      queryClient.setQueryData(queryKeys.workspace(workspaceId), response.data);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      setSelectedStep("preferences");
    },
  });
  const projectMutation = useMutation({
    mutationFn: () => {
      const name = projectName.trim();
      if (name.length < 2) throw new Error("Enter a project name.");
      return api.createProject(workspaceId, {
        name,
        description: projectDescription.trim() || null,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "projects"],
      });
      setSelectedStep("infrastructure");
    },
  });
  const preferencesMutation = useMutation({
    mutationFn: () =>
      api.updateWorkspaceOnboardingPreferences(workspaceId, {
        default_sync_mode: defaultSyncMode,
      }),
    onSuccess: async (response) => {
      queryClient.setQueryData<WorkspaceOnboardingState>(
        onboardingKey,
        (current) =>
          current
            ? {
                ...current,
                preferences: response.data.preferences,
                preferences_completed: true,
              }
            : current,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.workspace(workspaceId),
      });
      setSelectedStep("team");
    },
  });
  const inviteMutation = useMutation({
    mutationFn: () => {
      const selectedRole =
        inviteRole ||
        rolesQuery.data?.find((role) => role.key !== "owner")?.key;
      if (!selectedRole) throw new Error("Choose an available workspace role.");
      return api.createInvitation(workspaceId, {
        email: inviteEmail,
        role_key: selectedRole,
      });
    },
    onSuccess: async (invitation) => {
      setInviteEmail("");
      setInviteDelivery(invitation.email_delivery);
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "invitations"],
      });
    },
  });
  const stepMutation = useMutation({
    mutationFn: (
      payload: Parameters<typeof api.updateWorkspaceOnboardingStep>[1],
    ) => api.updateWorkspaceOnboardingStep(workspaceId, payload),
    onSuccess: (response, payload) => {
      queryClient.setQueryData(onboardingKey, response.data);
      queryClient.invalidateQueries({
        queryKey: queryKeys.workspaceReadiness(workspaceId),
      });
      setSelectedStep(payload.step === "team" ? "project" : "destination");
    },
  });
  const completeMutation = useMutation({
    mutationFn: () => api.completeWorkspaceOnboarding(workspaceId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.access(workspaceId),
      });
      router.replace(workspaceOverviewPath(slug));
    },
  });

  if (setupQuery.isPending) {
    return (
      <div className="page-content">
        <div className="entry-loading" role="status">
          <LoaderCircle aria-hidden="true" className="spin" size={18} />
          Resuming workspace setup
        </div>
      </div>
    );
  }
  if (setupQuery.isError || !state) {
    return (
      <div className="page-content">
        <section className="empty-state" aria-labelledby="setup-error-title">
          <h1 id="setup-error-title">Workspace setup unavailable</h1>
          <p>
            {setupQuery.error
              ? errorMessage(setupQuery.error)
              : "Workspace setup state was not returned."}
          </p>
          <button
            className="button button-secondary"
            onClick={() => void setupQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </div>
    );
  }
  if (!state.is_owner) {
    return (
      <div className="page-content">
        <section className="empty-state" aria-labelledby="setup-role-title">
          <h1 id="setup-role-title">Workspace setup belongs to its owner</h1>
          <p>
            Your membership onboarding is available below. Workspace
            provisioning steps are managed by an owner.
          </p>
        </section>
      </div>
    );
  }

  const activeError =
    preferencesMutation.error ??
    inviteMutation.error ??
    stepMutation.error ??
    settingsMutation.error ??
    profileMutation.error ??
    projectMutation.error ??
    completeMutation.error;
  const invited =
    inviteDelivery !== "failed" &&
    (inviteDelivery === "sent" || (invitationsQuery.data?.length ?? 0) > 0);
  const readiness = readinessQuery.data;
  const firstIncomplete = firstIncompleteStep(
    state,
    config,
    isProfileComplete(workspace),
    Boolean(savedProject),
    hasDestination,
    hasPipeline,
  );
  const isComplete = (stepId: SetupStep) => {
    if (stepId === "ai")
      return Boolean(state.ai_connection) || state.preferences_completed;
    if (stepId === "profile") return isProfileComplete(workspace);
    if (stepId === "preferences") return state.preferences_completed;
    if (stepId === "team") return state.team_status !== "not_started";
    if (stepId === "project") return Boolean(savedProject);
    if (stepId === "infrastructure")
      return Boolean(config.infrastructure_provider);
    if (stepId === "source") return isSourceComplete(state);
    if (stepId === "destination")
      return hasDestination || config.destination_skipped === true;
    if (stepId === "pipeline")
      return hasPipeline || config.pipeline_skipped === true;
    return readiness?.ready === true && firstIncomplete === "review";
  };
  const sourceHref = workspaceSourceSetupPath(slug, state.source_id);
  const destinationHref = `/onboarding/${encodeURIComponent(slug)}/storage?onboarding=1${
    config.infrastructure_provider
      ? `&provider=${encodeURIComponent(config.infrastructure_provider)}`
      : ""
  }`;
  const pipelineHref = `/onboarding/${encodeURIComponent(slug)}/pipelines?onboarding=1`;
  const activeSteps = setupSteps.filter(
    (item) => item.id !== "ai" || state.ai_connection_enabled,
  );
  const completedSteps = activeSteps.filter((item) =>
    isComplete(item.id),
  ).length;

  return (
    <main className="workspace-setup-page" id="main-content">
      <section
        aria-labelledby="workspace-setup-title"
        className="workspace-setup-card"
      >
        <p className="eyebrow">Welcome to Core</p>
        <h1 id="workspace-setup-title">Set up {workspaceName}</h1>
        <p className="workspace-setup-description">
          {state.ai_connection_enabled && "Connect an AI model now or later. "}
          Build a project foundation, choose where data should land, and connect
          the first parts of your data flow. You can skip optional connections
          and return later.
        </p>
        <div
          aria-label={`${completedSteps} of ${activeSteps.length} setup steps complete`}
          className="workspace-setup-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={activeSteps.length}
          aria-valuenow={completedSteps}
        >
          <span
            style={{ width: `${(completedSteps / activeSteps.length) * 100}%` }}
          />
        </div>
        <nav aria-label="Workspace setup progress">
          <ol className="workspace-setup-steps">
            {activeSteps.map((item, index) => {
              const complete = isComplete(item.id);
              return (
                <li key={item.id}>
                  <button
                    aria-current={step === item.id ? "step" : undefined}
                    className={
                      step === item.id
                        ? "workspace-setup-step active"
                        : "workspace-setup-step"
                    }
                    onClick={() => setSelectedStep(item.id)}
                    type="button"
                  >
                    <span className="workspace-setup-step-number">
                      {complete ? (
                        <CheckCircle2 aria-hidden="true" size={16} />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {activeError && (
          <div className="inline-alert error-alert" role="alert">
            {errorMessage(activeError)}
          </div>
        )}

        {step === "ai" && (
          <WorkspaceAIStep
            connection={state.ai_connection ?? null}
            workspaceId={workspaceId}
            onSkip={() =>
              setSelectedStep(
                firstIncompleteStep(
                  { ...state, ai_connection_enabled: false },
                  config,
                  isProfileComplete(workspace),
                  Boolean(savedProject),
                  hasDestination,
                  hasPipeline,
                ),
              )
            }
            onComplete={(connection) => {
              queryClient.setQueryData<WorkspaceOnboardingState>(
                onboardingKey,
                (current) =>
                  current ? { ...current, ai_connection: connection } : current,
              );
              void queryClient.invalidateQueries({
                queryKey: queryKeys.workspaceReadiness(workspaceId),
              });
              setSelectedStep(
                firstIncompleteStep(
                  { ...state, ai_connection: connection },
                  config,
                  isProfileComplete(workspace),
                  Boolean(savedProject),
                  hasDestination,
                  hasPipeline,
                ),
              );
            }}
          />
        )}
        {step === "profile" && (
          <section aria-labelledby="workspace-profile-title">
            <h2 id="workspace-profile-title">Workspace profile</h2>
            <p className="page-description">
              This is the workspace you’ll use to build and share data
              workflows.
            </p>
            <dl className="workspace-setup-review">
              <div>
                <dt>Workspace</dt>
                <dd>{workspaceName}</dd>
              </div>
              <div>
                <dt>Workspace type</dt>
                <dd>
                  {workspace.workspace_type === "organization"
                    ? "Organization"
                    : "Individual"}
                </dd>
              </div>
              {workspace.organization_profile && (
                <div>
                  <dt>Organization</dt>
                  <dd>
                    {workspace.organization_profile.organization_name}
                    {workspace.organization_profile.industry
                      ? ` · ${workspace.organization_profile.industry}`
                      : ""}
                  </dd>
                </div>
              )}
              {workspaceDescription && (
                <div>
                  <dt>Description</dt>
                  <dd>{workspaceDescription}</dd>
                </div>
              )}
            </dl>
            {workspace.workspace_type === "organization" &&
              !isProfileComplete(workspace) && (
                <form
                  className="workspace-setup-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    profileMutation.mutate();
                  }}
                >
                  <label className="form-field">
                    <span>
                      Organization name <b aria-hidden="true">*</b>
                    </span>
                    <input
                      autoComplete="organization"
                      minLength={2}
                      onChange={(event) =>
                        setOrganizationProfile((current) => ({
                          ...current,
                          organization_name: event.target.value,
                        }))
                      }
                      required
                      value={organizationProfile.organization_name}
                    />
                  </label>
                  <label className="form-field">
                    <span>Legal name</span>
                    <input
                      onChange={(event) =>
                        setOrganizationProfile((current) => ({
                          ...current,
                          legal_name: event.target.value,
                        }))
                      }
                      value={organizationProfile.legal_name ?? ""}
                    />
                  </label>
                  <label className="form-field">
                    <span>Website</span>
                    <input
                      autoComplete="url"
                      onChange={(event) =>
                        setOrganizationProfile((current) => ({
                          ...current,
                          website: event.target.value,
                        }))
                      }
                      type="url"
                      value={organizationProfile.website ?? ""}
                    />
                  </label>
                  <label className="form-field">
                    <span>Industry</span>
                    <input
                      onChange={(event) =>
                        setOrganizationProfile((current) => ({
                          ...current,
                          industry: event.target.value,
                        }))
                      }
                      value={organizationProfile.industry ?? ""}
                    />
                  </label>
                  <label className="form-field">
                    <span>Organization size</span>
                    <select
                      onChange={(event) =>
                        setOrganizationProfile((current) => ({
                          ...current,
                          size: isOrganizationSize(event.target.value)
                            ? event.target.value
                            : null,
                        }))
                      }
                      value={organizationProfile.size ?? ""}
                    >
                      <option value="">Select size</option>
                      <option value="1-10">1–10</option>
                      <option value="11-50">11–50</option>
                      <option value="51-200">51–200</option>
                      <option value="201-1000">201–1,000</option>
                      <option value="1000+">1,000+</option>
                    </select>
                  </label>
                  <button
                    className="button button-primary"
                    disabled={profileMutation.isPending}
                    type="submit"
                  >
                    {profileMutation.isPending ? "Saving…" : "Save profile"}
                    <ArrowRight aria-hidden="true" size={15} />
                  </button>
                </form>
              )}
            {isProfileComplete(workspace) && (
              <div className="workspace-setup-actions">
                <button
                  className="button button-primary"
                  onClick={() => setSelectedStep("preferences")}
                  type="button"
                >
                  Continue
                  <ArrowRight aria-hidden="true" size={15} />
                </button>
              </div>
            )}
          </section>
        )}

        {step === "preferences" && (
          <section aria-labelledby="workspace-preferences-title">
            <h2 id="workspace-preferences-title">Workspace preferences</h2>
            <p className="page-description">
              Choose the default synchronization mode for new data sources.
              Connector capabilities may limit the available modes.
            </p>
            <label className="form-field">
              <span>Default sync mode for new sources</span>
              <select
                onChange={(event) =>
                  setDefaultSyncMode(
                    event.target.value as typeof defaultSyncMode,
                  )
                }
                value={defaultSyncMode}
              >
                <option value="full_refresh">Full refresh</option>
                <option value="incremental">Incremental</option>
                <option value="streaming">Streaming</option>
              </select>
            </label>
            <div className="workspace-setup-actions">
              <button
                className="button button-primary"
                disabled={preferencesMutation.isPending}
                onClick={() => preferencesMutation.mutate()}
                type="button"
              >
                {preferencesMutation.isPending ? "Saving…" : "Save preferences"}
                <ArrowRight aria-hidden="true" size={15} />
              </button>
            </div>
          </section>
        )}

        {step === "team" && (
          <section aria-labelledby="workspace-team-title">
            <h2 id="workspace-team-title">Invite your team</h2>
            <p className="page-description">
              Invite teammates now or skip this step and invite them later from
              workspace settings.
            </p>
            {rolesQuery.isPending || invitationsQuery.isPending ? (
              <div className="entry-loading" role="status">
                <LoaderCircle aria-hidden="true" className="spin" size={16} />
                Loading workspace roles
              </div>
            ) : rolesQuery.isError || invitationsQuery.isError ? (
              <div>
                <div className="inline-alert error-alert" role="alert">
                  {errorMessage(rolesQuery.error ?? invitationsQuery.error)}
                  <button
                    className="text-button"
                    onClick={() => {
                      if (rolesQuery.isError) void rolesQuery.refetch();
                      if (invitationsQuery.isError)
                        void invitationsQuery.refetch();
                    }}
                    type="button"
                  >
                    Retry
                  </button>
                </div>
                <button
                  className="button button-secondary"
                  disabled={stepMutation.isPending}
                  onClick={() =>
                    stepMutation.mutate({ step: "team", status: "skipped" })
                  }
                  type="button"
                >
                  Skip team setup
                </button>
              </div>
            ) : (
              <>
                <form
                  className="workspace-setup-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    inviteMutation.mutate();
                  }}
                >
                  <label className="form-field">
                    <span>Teammate email</span>
                    <input
                      autoComplete="email"
                      onChange={(event) => setInviteEmail(event.target.value)}
                      required
                      type="email"
                      value={inviteEmail}
                    />
                  </label>
                  <label className="form-field">
                    <span>Workspace role</span>
                    <select
                      onChange={(event) => setInviteRole(event.target.value)}
                      value={
                        inviteRole ||
                        rolesQuery.data?.find((role) => role.key !== "owner")
                          ?.key ||
                        ""
                      }
                    >
                      {rolesQuery.data
                        ?.filter((role) => role.key !== "owner")
                        .map((role) => (
                          <option key={role.key} value={role.key}>
                            {role.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    className="button button-secondary"
                    disabled={
                      inviteMutation.isPending ||
                      !rolesQuery.data?.some((role) => role.key !== "owner")
                    }
                    type="submit"
                  >
                    {inviteMutation.isPending
                      ? "Sending invitation…"
                      : "Send invite"}
                  </button>
                </form>
                {inviteDelivery === "sent" && (
                  <p className="workspace-setup-success" role="status">
                    Invitation sent. You can invite another teammate or
                    continue.
                  </p>
                )}
                {inviteDelivery === "failed" && (
                  <div className="inline-alert error-alert" role="alert">
                    The invitation was saved, but its email could not be sent.
                    Retry the invite or skip setup; verify mail delivery before
                    relying on the invitation.
                  </div>
                )}
                {(invitationsQuery.data?.length ?? 0) > 0 && (
                  <p className="workspace-setup-success" role="status">
                    {invitationsQuery.data?.length} pending workspace
                    invitation(s) already exist.
                  </p>
                )}
                <div className="workspace-setup-actions">
                  <button
                    className="button button-primary"
                    disabled={stepMutation.isPending}
                    onClick={() =>
                      stepMutation.mutate({
                        step: "team",
                        status: invited ? "invited" : "skipped",
                      })
                    }
                    type="button"
                  >
                    {invited ? "Continue" : "Continue without inviting"}
                    <ArrowRight aria-hidden="true" size={15} />
                  </button>
                  {invited && (
                    <button
                      className="button button-secondary"
                      disabled={stepMutation.isPending}
                      onClick={() =>
                        stepMutation.mutate({ step: "team", status: "skipped" })
                      }
                      type="button"
                    >
                      Skip this step
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {step === "project" && (
          <section aria-labelledby="workspace-project-title">
            <h2 id="workspace-project-title">Create your first project</h2>
            <p className="page-description">
              Projects give your team a named place to organize related data
              work.
            </p>
            {projectsQuery.isPending ? (
              <div className="entry-loading" role="status">
                <LoaderCircle aria-hidden="true" className="spin" size={16} />
                Checking existing projects
              </div>
            ) : projectsQuery.isError ? (
              <div className="inline-alert error-alert" role="alert">
                {errorMessage(projectsQuery.error)}
                <button
                  className="text-button"
                  onClick={() => void projectsQuery.refetch()}
                  type="button"
                >
                  Retry
                </button>
              </div>
            ) : savedProject ? (
              <>
                <p className="workspace-setup-success" role="status">
                  <CheckCircle2 aria-hidden="true" size={16} />
                  {savedProject.name} is ready.
                </p>
                <div className="workspace-setup-actions">
                  <button
                    className="button button-primary"
                    onClick={() => setSelectedStep("infrastructure")}
                    type="button"
                  >
                    Continue
                    <ArrowRight aria-hidden="true" size={15} />
                  </button>
                </div>
              </>
            ) : (
              <form
                className="workspace-setup-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  projectMutation.mutate();
                }}
              >
                <label className="form-field">
                  <span>
                    Project name <b aria-hidden="true">*</b>
                  </span>
                  <input
                    autoComplete="off"
                    maxLength={100}
                    minLength={2}
                    onChange={(event) => setProjectName(event.target.value)}
                    required
                    value={projectName}
                  />
                </label>
                <label className="form-field">
                  <span>Description</span>
                  <textarea
                    maxLength={1000}
                    onChange={(event) =>
                      setProjectDescription(event.target.value)
                    }
                    rows={3}
                    value={projectDescription}
                  />
                </label>
                <button
                  className="button button-primary"
                  disabled={
                    projectMutation.isPending || projectName.trim().length < 2
                  }
                  type="submit"
                >
                  {projectMutation.isPending ? "Creating…" : "Create project"}
                  <ArrowRight aria-hidden="true" size={15} />
                </button>
              </form>
            )}
          </section>
        )}

        {step === "infrastructure" && (
          <section aria-labelledby="workspace-infrastructure-title">
            <h2 id="workspace-infrastructure-title">
              Choose your storage infrastructure
            </h2>
            <p className="page-description">
              This sets the provider for your first destination connection. Core
              will not create or provision cloud infrastructure for you.
            </p>
            <label className="form-field">
              <span>Storage provider</span>
              <select
                onChange={(event) =>
                  setInfrastructureProvider(
                    isInfrastructureProvider(event.target.value)
                      ? event.target.value
                      : "minio",
                  )
                }
                value={infrastructureProvider}
              >
                <option value="minio">MinIO</option>
                <option value="aws_s3">Amazon S3</option>
                <option value="cloudflare_r2">Cloudflare R2</option>
              </select>
            </label>
            <p className="page-description">
              You can choose a different provider when adding other destinations
              later.
            </p>
            <div className="workspace-setup-actions">
              <button
                className="button button-primary"
                disabled={settingsMutation.isPending}
                onClick={() =>
                  settingsMutation.mutate({
                    config: {
                      ...config,
                      infrastructure_provider: infrastructureProvider,
                    },
                    nextStep: "source",
                  })
                }
                type="button"
              >
                {settingsMutation.isPending ? "Saving…" : "Save selection"}
                <ArrowRight aria-hidden="true" size={15} />
              </button>
            </div>
          </section>
        )}

        {step === "source" && (
          <section aria-labelledby="workspace-source-title">
            <h2 id="workspace-source-title">Connect a data source</h2>
            {state.source_status === "pending" && (
              <div className="inline-alert info-alert" role="status">
                A source is saved but still needs a successful connection test.
                Resume testing or skip source setup.
              </div>
            )}
            {state.source_status === "connected" && (
              <p className="workspace-setup-success" role="status">
                The selected data source passed its connection test.
              </p>
            )}
            {state.source_status !== "pending" && (
              <p className="page-description">
                Configure, save, and test a registered connector now, or skip
                this optional step. Credentials stay in workspace credential
                storage and are never placed in connector configuration.
              </p>
            )}
            <div className="workspace-setup-actions">
              <Link className="button button-primary" href={sourceHref}>
                {state.source_status === "pending"
                  ? "Resume connection test"
                  : "Select a connector"}
                <ArrowRight aria-hidden="true" size={15} />
              </Link>
              <button
                className="button button-secondary"
                disabled={stepMutation.isPending}
                onClick={() =>
                  stepMutation.mutate({ step: "source", status: "skipped" })
                }
                type="button"
              >
                Skip for now
              </button>
            </div>
          </section>
        )}

        {step === "destination" && (
          <section aria-labelledby="workspace-destination-title">
            <h2 id="workspace-destination-title">
              Configure your first destination
            </h2>
            <p className="page-description">
              Destinations store processed data. Your infrastructure choice is{" "}
              {config.infrastructure_provider?.replaceAll("_", " ") ??
                "not set"}
              . This step is optional and can be completed later.
            </p>
            {destinationsQuery.isPending ? (
              <div className="entry-loading" role="status">
                <LoaderCircle aria-hidden="true" className="spin" size={16} />
                Checking storage connections
              </div>
            ) : destinationsQuery.isError ? (
              <div className="inline-alert error-alert" role="alert">
                {errorMessage(destinationsQuery.error)}
                <button
                  className="text-button"
                  onClick={() => void destinationsQuery.refetch()}
                  type="button"
                >
                  Retry
                </button>
              </div>
            ) : hasDestination ? (
              <p className="workspace-setup-success" role="status">
                <CheckCircle2 aria-hidden="true" size={16} />A destination is
                configured.
              </p>
            ) : null}
            <div className="workspace-setup-actions">
              <Link className="button button-primary" href={destinationHref}>
                {hasDestination
                  ? "Add another destination"
                  : "Configure destination"}
                <ArrowRight aria-hidden="true" size={15} />
              </Link>
              <button
                className="button button-secondary"
                disabled={settingsMutation.isPending}
                onClick={() =>
                  settingsMutation.mutate({
                    config: { ...config, destination_skipped: true },
                    nextStep: "pipeline",
                  })
                }
                type="button"
              >
                Skip for now
              </button>
            </div>
          </section>
        )}

        {step === "pipeline" && (
          <section aria-labelledby="workspace-pipeline-title">
            <h2 id="workspace-pipeline-title">Create your first pipeline</h2>
            <p className="page-description">
              Start with a pipeline draft. It records pipeline metadata only;
              add tasks and publish a version before running it.
            </p>
            {pipelinesQuery.isPending ? (
              <div className="entry-loading" role="status">
                <LoaderCircle aria-hidden="true" className="spin" size={16} />
                Checking pipelines
              </div>
            ) : pipelinesQuery.isError ? (
              <div className="inline-alert error-alert" role="alert">
                {errorMessage(pipelinesQuery.error)}
                <button
                  className="text-button"
                  onClick={() => void pipelinesQuery.refetch()}
                  type="button"
                >
                  Retry
                </button>
              </div>
            ) : hasPipeline ? (
              <p className="workspace-setup-success" role="status">
                <CheckCircle2 aria-hidden="true" size={16} />A pipeline is
                ready.
              </p>
            ) : null}
            <div className="workspace-setup-actions">
              <Link className="button button-primary" href={pipelineHref}>
                {hasPipeline ? "Create another pipeline" : "Create pipeline"}
                <ArrowRight aria-hidden="true" size={15} />
              </Link>
              <button
                className="button button-secondary"
                disabled={settingsMutation.isPending}
                onClick={() =>
                  settingsMutation.mutate({
                    config: { ...config, pipeline_skipped: true },
                    nextStep: "review",
                  })
                }
                type="button"
              >
                Skip for now
              </button>
            </div>
          </section>
        )}

        {step === "review" && (
          <section aria-labelledby="workspace-review-title">
            <h2 id="workspace-review-title">Review workspace</h2>
            <dl className="workspace-setup-review">
              <div>
                <dt>Workspace profile</dt>
                <dd>
                  {workspaceName} · {slug} ·{" "}
                  {workspace.workspace_type === "organization"
                    ? workspace.organization_profile?.organization_name
                    : "Individual"}
                  {workspaceDescription ? ` · ${workspaceDescription}` : ""}
                </dd>
              </div>
              <div>
                <dt>Default source sync mode</dt>
                <dd>
                  {state.preferences.default_sync_mode.replaceAll("_", " ")}
                </dd>
              </div>
              <div>
                <dt>Team invitations</dt>
                <dd>
                  {state.team_status === "invited"
                    ? "Invitations created"
                    : state.team_status === "skipped"
                      ? "Skipped"
                      : "Not decided"}
                </dd>
              </div>
              <div>
                <dt>First project</dt>
                <dd>{savedProject?.name ?? "Not created"}</dd>
              </div>
              <div>
                <dt>Infrastructure</dt>
                <dd>
                  {config.infrastructure_provider?.replaceAll("_", " ") ??
                    "Not selected"}
                </dd>
              </div>
              <div>
                <dt>Data source</dt>
                <dd>
                  {state.source_status === "connected"
                    ? "Connection tested"
                    : state.source_status === "skipped"
                      ? "Skipped"
                      : state.source_status === "pending"
                        ? "Testing pending"
                        : "Not connected"}
                </dd>
              </div>
              <div>
                <dt>Destination</dt>
                <dd>
                  {hasDestination
                    ? "Configured"
                    : config.destination_skipped
                      ? "Skipped"
                      : "Not configured"}
                </dd>
              </div>
              <div>
                <dt>First pipeline</dt>
                <dd>
                  {hasPipeline
                    ? "Created"
                    : config.pipeline_skipped
                      ? "Skipped"
                      : "Not created"}
                </dd>
              </div>
            </dl>
            {readinessQuery.isPending ? (
              <div className="entry-loading" role="status">
                <LoaderCircle aria-hidden="true" className="spin" size={16} />
                Validating workspace readiness
              </div>
            ) : readinessQuery.isError ? (
              <div className="inline-alert error-alert" role="alert">
                {errorMessage(readinessQuery.error)}
                <button
                  className="text-button"
                  onClick={() => void readinessQuery.refetch()}
                  type="button"
                >
                  Retry validation
                </button>
              </div>
            ) : readiness ? (
              readiness.ready ? (
                <p className="workspace-setup-success" role="status">
                  <CheckCircle2 aria-hidden="true" size={16} />
                  Workspace readiness checks passed.
                </p>
              ) : (
                <div className="workspace-setup-blockers" role="alert">
                  <strong>Provisioning needs attention</strong>
                  <ul>
                    {readiness.blockers.map((blocker) => (
                      <li key={`${blocker.step}-${blocker.message}`}>
                        {blocker.message}
                        {blocker.step !== "profile" &&
                          blocker.step !== "membership" && (
                            <button
                              className="text-button"
                              onClick={() => {
                                if (
                                  blocker.step === "profile" ||
                                  blocker.step === "membership"
                                )
                                  return;
                                setSelectedStep(blocker.step);
                              }}
                              type="button"
                            >
                              Resume {blocker.step} setup
                            </button>
                          )}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            ) : null}
            <div className="workspace-setup-actions">
              <button
                className="button button-secondary"
                disabled={readinessQuery.isFetching}
                onClick={() => void readinessQuery.refetch()}
                type="button"
              >
                {readinessQuery.isFetching
                  ? "Validating…"
                  : "Validate readiness"}
              </button>
              <button
                className="button button-primary"
                disabled={!readiness?.ready || completeMutation.isPending}
                onClick={() => completeMutation.mutate()}
                type="button"
              >
                {completeMutation.isPending
                  ? "Completing setup…"
                  : "Complete onboarding"}
                <ArrowRight aria-hidden="true" size={15} />
              </button>
            </div>
          </section>
        )}
      </section>
    </main>
  );
}
