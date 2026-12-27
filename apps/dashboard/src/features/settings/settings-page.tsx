"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { KeyRound, UserRound } from "lucide-react";
import Link from "next/link";
import { workspaceAISetupPath } from "../workspaces/workspace-entry-paths";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { api, type Workspace } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { authNotify } from "@/lib/notifications/auth-events";
import { useWorkspaceScope } from "../workspaces/hooks";
import { NotificationSettings } from "../notifications/notification-settings";
import { WorkspaceProfileEditor } from "./workspace-profile-editor";
import { SessionManagement } from "./session-management";
import { WorkspaceManagement } from "../workspaces/workspace-management";
import { AccountDeletion } from "./account-deletion";

export function SettingsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions, accessQuery, workspaceQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("viewer");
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

  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      </Page>
    );
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking workspace settings access" />
      </Page>
    );
  if (!workspace || !permissions.has("workspace.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  const currentRole = rolesQuery.data?.find(
    (role) => role.key === accessQuery.data?.role,
  );
  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Personal account and preferences are separate from settings shared by this workspace."
      />
      <Section
        title="Personal account"
        description="Identity is managed by your configured OpenID Connect provider."
      >
        {profileQuery.isPending ? (
          <LoadingState label="Loading your account" />
        ) : profileQuery.isError ? (
          <ErrorState
            error={profileQuery.error}
            onRetry={() => void profileQuery.refetch()}
          />
        ) : (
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
        )}
      </Section>
      <WorkspaceProfileEditor
        key={`${workspace.id}:${workspace.updated_at}`}
        workspace={workspace}
        canEdit={permissions.has("workspace.update")}
        onSaved={(saved: Workspace) => {
          queryClient.setQueryData<Workspace[]>(queryKeys.workspaces, (old) =>
            old?.map((item) =>
              item.id === saved.id ? { ...item, ...saved } : item,
            ),
          );
          void queryClient.invalidateQueries({
            queryKey: queryKeys.workspaces,
          });
        }}
      />
      {accessQuery.data?.role === "owner" &&
        permissions.has("workspace.update") && (
          <Section
            title="AI model"
            description="Connect or replace the model used by this workspace’s AI features."
          >
            <Link
              className="button button-secondary"
              href={workspaceAISetupPath(workspaceSlug)}
            >
              Manage AI provider
            </Link>
          </Section>
        )}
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
                  {(rolesQuery.data ?? [])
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
                disabled={
                  createInvitationMutation.isPending ||
                  !rolesQuery.data?.some(
                    (role) => role.key === inviteRole && role.key !== "owner",
                  )
                }
                type="submit"
              >
                {createInvitationMutation.isPending
                  ? "Sending invitation…"
                  : "Send invitation"}
              </button>
            </form>
          )}
          {rolesQuery.isError && (
            <ErrorState
              error={rolesQuery.error}
              onRetry={() => void rolesQuery.refetch()}
            />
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
        description="Sensitive credential and MFA actions remain provider-managed in Keycloak."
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
      </Section>
      <SessionManagement />
      <WorkspaceManagement workspace={workspace} permissions={permissions} />
      {profileQuery.data?.email_verified && <AccountDeletion />}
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
