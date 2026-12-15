"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { KeyRound, UserRound } from "lucide-react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { authNotify } from "@/lib/notifications/auth-events";
import { useWorkspaceScope } from "../workspaces/hooks";
import { NotificationSettings } from "../notifications/notification-settings";
import { WorkspaceManagement } from "../workspaces/workspace-management";

export function SettingsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("viewer");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(
    null,
  );
  const [sessionError, setSessionError] = useState<string | null>(null);
  const sessionsQuery = useQuery({
    queryKey: ["auth", "sessions"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/auth/sessions", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw new Error("Session inventory is unavailable");
      const payload: unknown = await response.json();
      if (
        typeof payload !== "object" ||
        payload === null ||
        !("data" in payload) ||
        typeof payload.data !== "object" ||
        payload.data === null ||
        !("sessions" in payload.data) ||
        !Array.isArray(payload.data.sessions)
      ) {
        throw new Error("Session inventory response is invalid");
      }
      const validSessions = payload.data.sessions.filter(
        (
          session,
        ): session is {
          id: string;
          createdAt: string;
          lastSeenAt: string;
          userAgent: string | null;
          current: boolean;
        } =>
          typeof session === "object" &&
          session !== null &&
          "id" in session &&
          typeof session.id === "string" &&
          "createdAt" in session &&
          typeof session.createdAt === "string" &&
          "lastSeenAt" in session &&
          typeof session.lastSeenAt === "string" &&
          "userAgent" in session &&
          (typeof session.userAgent === "string" ||
            session.userAgent === null) &&
          "current" in session &&
          typeof session.current === "boolean",
      );
      if (validSessions.length !== payload.data.sessions.length) {
        throw new Error("Session inventory contains invalid records");
      }
      return validSessions;
    },
  });
  const profileQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api.me(),
  });
  const rolesQuery = useQuery({
    queryKey: ["workspace", workspace?.id ?? workspaceSlug, "roles"],
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.roles(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace && permissions.has("workspace.read")),
  });
  const invitationsQuery = useQuery({
    queryKey: ["workspace", workspace?.id ?? workspaceSlug, "invitations"],
    queryFn: async ({ signal }) => api.invitations(workspace!.id, signal),
    enabled: Boolean(
      workspace &&
      permissions.has("members.read") &&
      permissions.has("members.invite"),
    ),
  });
  const createInvitationMutation = useMutation({
    mutationFn: (payload: { email: string; role_key: string }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createInvitation(workspace.id, payload);
    },
    onSuccess: async (invitation) => {
      setInviteEmail("");
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id, "invitations"],
      });
      if (invitation.email_delivery === "sent") {
        authNotify.emit("WORKSPACE_INVITATION_CREATED", {
          operationId: invitation.id,
        });
      } else if (invitation.email_delivery === "failed") {
        authNotify.emit("WORKSPACE_INVITATION_EMAIL_FAILED", {
          operationId: invitation.id,
        });
      } else {
        authNotify.emit("WORKSPACE_INVITATION_CREATED", {
          operationId: invitation.id,
        });
      }
    },
    onError: () => authNotify.emit("WORKSPACE_INVITATION_FAILED"),
  });
  const revokeInvitationMutation = useMutation({
    mutationFn: (invitationId: string) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.revokeInvitation(workspace.id, invitationId);
    },
    onSuccess: async (_, invitationId) => {
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id, "invitations"],
      });
      authNotify.emit("WORKSPACE_INVITATION_REVOKED", {
        operationId: invitationId,
      });
    },
    onError: () => authNotify.emit("WORKSPACE_INVITATION_REVOKE_FAILED"),
  });

  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace settings" />
      </div>
    );
  if (workspace.status !== "active") {
    return (
      <Page>
        <PageHeader
          title="Workspace settings"
          description="Manage workspace access and lifecycle."
        />
        <WorkspaceManagement workspace={workspace} permissions={permissions} />
      </Page>
    );
  }
  if (!permissions.has("workspace.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  if (profileQuery.isPending || rolesQuery.isPending || accessQuery.isPending) {
    return (
      <Page>
        <LoadingState label="Loading account and workspace settings" />
      </Page>
    );
  }
  if (profileQuery.isError)
    return (
      <Page>
        <ErrorState
          error={profileQuery.error}
          onRetry={() => void profileQuery.refetch()}
        />
      </Page>
    );
  if (rolesQuery.isError)
    return (
      <Page>
        <ErrorState
          error={rolesQuery.error}
          onRetry={() => void rolesQuery.refetch()}
        />
      </Page>
    );
  const currentRole = rolesQuery.data.find(
    (role) => role.key === accessQuery.data?.role,
  );
  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Account and workspace access information."
      />
      <Section
        title="Personal account"
        description="Identity is managed by your configured OpenID Connect provider."
      >
        <div className="settings-card">
          <span className="settings-icon">
            <UserRound size={18} />
          </span>
          <div className="settings-content">
            <strong>{profileQuery.data.display_name}</strong>
            <span>{profileQuery.data.email}</span>
            <small>
              {profileQuery.data.email_verified
                ? "Verified email"
                : "Email verification status unavailable"}
            </small>
          </div>
          <form action="/api/auth/logout" method="post">
            <button className="button button-secondary" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </Section>
      <Section
        title="Workspace access"
        description={`Your active membership in ${workspace.name}.`}
      >
        <div className="settings-card">
          <span className="settings-icon">
            <KeyRound size={18} />
          </span>
          <div className="settings-content">
            <strong>
              {currentRole?.name ?? accessQuery.data?.role ?? "Workspace role"}
            </strong>
            <span>
              {currentRole?.description ??
                "Permissions are resolved by the API for each workspace request."}
            </span>
            <small>
              {accessQuery.data?.permissions.length ?? 0} granted permissions
            </small>
          </div>
        </div>
        <div className="permission-list">
          {accessQuery.data?.permissions.map((permission) => (
            <span className="permission-chip" key={permission}>
              {permission}
            </span>
          ))}
          {accessQuery.data?.permissions.length === 0 && (
            <EmptyState
              title="No permissions returned"
              description="Ask a workspace administrator to review role configuration."
            />
          )}
        </div>
      </Section>
      {(permissions.has("members.read") ||
        permissions.has("members.invite")) && (
        <Section
          title="Workspace invitations"
          description="Invite people to this workspace with an explicit role."
        >
          {permissions.has("members.invite") && (
            <form
              className="workspace-form"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                createInvitationMutation.mutate({
                  email: inviteEmail,
                  role_key: inviteRole,
                });
              }}
            >
              <label className="form-field">
                <span>Email address</span>
                <input
                  autoComplete="email"
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@company.com"
                  required
                  type="email"
                  value={inviteEmail}
                />
              </label>
              <label className="form-field">
                <span>Workspace role</span>
                <select
                  onChange={(event) => setInviteRole(event.target.value)}
                  value={inviteRole}
                >
                  {rolesQuery.data
                    .filter((role) => role.key !== "owner")
                    .map((role) => (
                      <option key={role.key} value={role.key}>
                        {role.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="button button-primary"
                disabled={createInvitationMutation.isPending}
                type="submit"
              >
                {createInvitationMutation.isPending
                  ? "Sending invitation…"
                  : "Send invitation"}
              </button>
            </form>
          )}
          {permissions.has("members.read") && (
            <div className="permission-list" style={{ marginTop: 16 }}>
              {invitationsQuery.isPending && (
                <small className="settings-copy">Loading invitations…</small>
              )}
              {invitationsQuery.isError && (
                <div className="inline-alert error-alert" role="alert">
                  Invitations could not be loaded.
                </div>
              )}
              {invitationsQuery.data?.map((invitation) => (
                <div className="settings-card" key={invitation.id}>
                  <div className="settings-content">
                    <strong>{invitation.email}</strong>
                    <small>
                      Pending · expires{" "}
                      {new Date(invitation.expires_at).toLocaleDateString()}
                    </small>
                  </div>
                  {permissions.has("members.update") && (
                    <button
                      aria-label={`Revoke invitation for ${invitation.email}`}
                      className="button button-secondary"
                      disabled={revokeInvitationMutation.isPending}
                      onClick={() =>
                        revokeInvitationMutation.mutate(invitation.id)
                      }
                      type="button"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
              {invitationsQuery.isSuccess &&
                invitationsQuery.data.length === 0 && (
                  <EmptyState
                    title="No pending invitations"
                    description="Invite a teammate with the form above."
                  />
                )}
            </div>
          )}
        </Section>
      )}
      <Section
        title="Security tools"
        description="Review active Core sessions and manage credentials."
      >
        <div className="inline-alert info-alert">
          Use the Core account security page to change your password, manage MFA
          devices, and review recovery codes.
        </div>
        {process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER && (
          <a
            className="button button-secondary"
            href={`${process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER.replace(/\/+$/, "")}/account`}
            rel="noreferrer"
          >
            Manage account security
          </a>
        )}
        {sessionsQuery.isPending && (
          <LoadingState label="Loading active sessions" />
        )}
        {sessionsQuery.isError && (
          <ErrorState
            error={sessionsQuery.error}
            title="Sessions unavailable"
            onRetry={() => void sessionsQuery.refetch()}
          />
        )}
        {sessionsQuery.isSuccess && (
          <div className="settings-session-list">
            {sessionsQuery.data.length === 0 ? (
              <EmptyState
                title="No active sessions found"
                description="Sign in again to create a new session."
              />
            ) : (
              <ul>
                {sessionsQuery.data.map((session) => (
                  <li key={session.id}>
                    <div className="settings-session-details">
                      <strong>
                        {session.current ? "This device" : "Other session"}
                        {session.current ? " · Current" : ""}
                      </strong>
                      <span>
                        Started{" "}
                        {session.createdAt
                          ? new Date(session.createdAt).toLocaleString()
                          : "time unavailable"}
                      </span>
                      <span>
                        Last refreshed{" "}
                        {session.lastSeenAt
                          ? new Date(session.lastSeenAt).toLocaleString()
                          : "time unavailable"}
                      </span>
                      {session.userAgent && (
                        <span className="settings-session-agent">
                          {session.userAgent}
                        </span>
                      )}
                    </div>
                    <button
                      aria-label={
                        session.current
                          ? "Sign out this device"
                          : `Revoke session started ${session.createdAt}`
                      }
                      className="button button-secondary"
                      disabled={revokingSessionId !== null}
                      onClick={async () => {
                        setRevokingSessionId(session.id);
                        setSessionError(null);
                        try {
                          const response = await fetch(
                            "/api/auth/sessions/revoke",
                            {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ session_id: session.id }),
                            },
                          );
                          const result: unknown = await response.json();
                          if (!response.ok) {
                            throw new Error("Session revocation failed");
                          }
                          if (
                            typeof result !== "object" ||
                            result === null ||
                            !("data" in result) ||
                            typeof result.data !== "object" ||
                            result.data === null ||
                            !("revoked" in result.data) ||
                            result.data.revoked !== true
                          ) {
                            throw new Error(
                              "Session revocation response is invalid",
                            );
                          }
                          if (
                            "logout_url" in result.data &&
                            typeof result.data.logout_url === "string"
                          ) {
                            window.location.assign(result.data.logout_url);
                            return;
                          }
                          await sessionsQuery.refetch();
                        } catch {
                          setSessionError(
                            "This session could not be revoked. Try again.",
                          );
                        } finally {
                          setRevokingSessionId(null);
                        }
                      }}
                      type="button"
                    >
                      {revokingSessionId === session.id
                        ? "Revoking…"
                        : session.current
                          ? "Sign out"
                          : "Revoke"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button
          className="button button-secondary"
          disabled={revokingSessions}
          onClick={async () => {
            setRevokingSessions(true);
            setSessionError(null);
            try {
              const response = await fetch("/api/auth/sessions/revoke-all", {
                method: "POST",
              });
              if (!response.ok) throw new Error("Session revocation failed");
              const result: unknown = await response.json();
              if (
                !result ||
                typeof result !== "object" ||
                !("data" in result) ||
                !result.data ||
                typeof result.data !== "object" ||
                !("logout_url" in result.data) ||
                typeof result.data.logout_url !== "string"
              )
                throw new Error("Session revocation response is invalid");
              window.location.assign(result.data.logout_url);
            } catch {
              setSessionError("Your sessions could not be revoked. Try again.");
              setRevokingSessions(false);
            }
          }}
          type="button"
        >
          {revokingSessions ? "Signing out…" : "Sign out of all Core sessions"}
        </button>
        {sessionError && (
          <div className="inline-alert error-alert" role="alert">
            {sessionError}
          </div>
        )}
      </Section>
      <WorkspaceManagement workspace={workspace} permissions={permissions} />
      <Section
        title="Delete account"
        description="Remove your Core access and request permanent identity deletion."
      >
        <p className="settings-copy">
          Workspace data is retained. Transfer ownership of any workspace before
          proceeding. Your Core profile is anonymized immediately, and your
          Keycloak identity is deleted after the request is processed.
        </p>
        <form
          className="workspace-form"
          onSubmit={async (event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            setDeletingAccount(true);
            setDeleteError(null);
            try {
              const response = await fetch("/api/auth/account", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ confirmation: deleteConfirmation }),
              });
              if (!response.ok) {
                const result: unknown = await response.json().catch(() => null);
                const code =
                  typeof result === "object" &&
                  result !== null &&
                  "error" in result &&
                  typeof result.error === "string"
                    ? result.error
                    : "";
                setDeleteError(
                  code === "ACCOUNT_OWNS_WORKSPACE"
                    ? "Transfer workspace ownership before deleting your account."
                    : "Your account could not be deleted. Try again or contact support.",
                );
                return;
              }
              const result: unknown = await response.json();
              if (
                typeof result !== "object" ||
                result === null ||
                !("data" in result) ||
                typeof result.data !== "object" ||
                result.data === null ||
                !("logout_url" in result.data) ||
                typeof result.data.logout_url !== "string"
              ) {
                throw new Error(
                  "Account deletion returned an invalid response.",
                );
              }
              window.location.assign(result.data.logout_url);
            } catch {
              setDeleteError(
                "Your account could not be deleted. Try again or contact support.",
              );
            } finally {
              setDeletingAccount(false);
            }
          }}
        >
          <label className="form-field">
            <span>Type DELETE to confirm</span>
            <input
              autoComplete="off"
              onChange={(event) => setDeleteConfirmation(event.target.value)}
              required
              value={deleteConfirmation}
            />
          </label>
          {deleteError && (
            <div className="inline-alert error-alert" role="alert">
              {deleteError}
            </div>
          )}
          <button
            className="button button-danger"
            disabled={deleteConfirmation !== "DELETE" || deletingAccount}
            type="submit"
          >
            {deletingAccount ? "Deleting account…" : "Delete my account"}
          </button>
        </form>
      </Section>
      <Section title="Preferences">
        <div className="inline-alert info-alert">
          Theme preference is stored in this browser and can be changed from the
          header. No sensitive session data is stored in browser storage.
        </div>
      </Section>
      <NotificationSettings
        workspaceId={workspace.id}
        canManage={permissions.has("notifications.manage")}
      />
    </Page>
  );
}
