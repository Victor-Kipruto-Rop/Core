"use client";

import {
  workspaceSourceSetupPath,
  workspaceOverviewPath,
} from "./workspace-entry-paths";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type WorkspaceOnboardingState } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { queryKeys } from "@/lib/query-keys";

import { WorkspaceAIStep } from "./workspace-ai-step";

type SetupStep = "ai" | "preferences" | "team" | "source" | "review";

const setupSteps: { id: SetupStep; label: string }[] = [
  { id: "ai", label: "Connect AI provider" },
  { id: "preferences", label: "Preferences" },
  { id: "team", label: "Invite team" },
  { id: "source", label: "Connect data source" },
  { id: "review", label: "Review" },
];

function firstIncompleteStep(state: WorkspaceOnboardingState): SetupStep {
  if (
    state.ai_connection_enabled &&
    !state.ai_connection &&
    !state.preferences_completed
  ) {
    return "ai";
  }
  if (!state.preferences_completed) return "preferences";
  if (state.team_status === "not_started") return "team";
  if (
    state.source_status === "not_started" ||
    state.source_status === "pending"
  ) {
    return "source";
  }
  return "review";
}

export function WorkspaceProvisioningWizard({
  slug,
  workspaceId,
  workspaceName,
  workspaceDescription,
}: {
  slug: string;
  workspaceId: string;
  workspaceName: string;
  workspaceDescription: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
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
  const state = setupQuery.data;
  const savedSyncMode = state?.preferences.default_sync_mode;
  const step =
    selectedStep ?? (state ? firstIncompleteStep(state) : "preferences");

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
      setSelectedStep(payload.step === "team" ? "source" : "review");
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
      <main className="page-content" id="main-content">
        <div className="entry-loading" role="status">
          <LoaderCircle aria-hidden="true" className="spin" size={18} />
          Resuming workspace setup
        </div>
      </main>
    );
  }
  if (setupQuery.isError || !state) {
    return (
      <main className="page-content" id="main-content">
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
      </main>
    );
  }
  if (!state.is_owner) {
    return (
      <main className="page-content" id="main-content">
        <section className="empty-state" aria-labelledby="setup-role-title">
          <h1 id="setup-role-title">Workspace setup belongs to its owner</h1>
          <p>
            Continue through your membership onboarding. Workspace provisioning
            steps are managed by an owner.
          </p>
        </section>
      </main>
    );
  }

  const activeError =
    preferencesMutation.error ??
    inviteMutation.error ??
    stepMutation.error ??
    completeMutation.error;
  const invited =
    inviteDelivery !== "failed" &&
    (inviteDelivery === "sent" || (invitationsQuery.data?.length ?? 0) > 0);
  const readiness = readinessQuery.data;
  const sourceHref = workspaceSourceSetupPath(slug, state.source_id);

  return (
    <main className="workspace-setup-page" id="main-content">
      <section
        aria-labelledby="workspace-setup-title"
        className="workspace-setup-card"
      >
        <p className="eyebrow">Welcome to Core</p>
        <h1 id="workspace-setup-title">Set up {workspaceName}</h1>
        <p className="workspace-setup-description">
          {state.ai_connection_enabled &&
            "You can connect an AI model now or later. "}
          Finish the required preferences, optionally invite teammates and
          connect a source, then verify workspace readiness.
        </p>
        <nav aria-label="Workspace setup progress">
          <ol className="workspace-setup-steps">
            {setupSteps
              .filter((item) => item.id !== "ai" || state.ai_connection_enabled)
              .map((item, index) => {
                const isComplete =
                  (item.id === "ai" && Boolean(state.ai_connection)) ||
                  (item.id === "preferences" && state.preferences_completed) ||
                  (item.id === "team" && state.team_status !== "not_started") ||
                  (item.id === "source" &&
                    ["connected", "skipped"].includes(state.source_status)) ||
                  (item.id === "review" && readiness?.ready === true);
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
                        {isComplete ? (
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
                firstIncompleteStep({
                  ...state,
                  ai_connection_enabled: false,
                }),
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
                firstIncompleteStep({ ...state, ai_connection: connection }),
              );
            }}
          />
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

        {step === "review" && (
          <section aria-labelledby="workspace-review-title">
            <h2 id="workspace-review-title">Review workspace</h2>
            <dl className="workspace-setup-review">
              <div>
                <dt>Workspace profile</dt>
                <dd>
                  {workspaceName} · {slug}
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
                    : "Skipped"}
                </dd>
              </div>
              <div>
                <dt>Data source</dt>
                <dd>
                  {state.source_status === "connected"
                    ? "Connection tested"
                    : "Skipped"}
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
