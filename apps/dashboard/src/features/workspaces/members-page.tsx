"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type WorkspaceMember } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { useWorkspaceScope } from "./hooks";
import "./members-page.css";

type Change = "role" | "suspend" | "restore" | "remove";

export function MembersPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const cache = useQueryClient();
  const workspaceId = workspace?.id ?? "";
  const mayRead = Boolean(
    workspace && accessQuery.isSuccess && permissions.has("members.read"),
  );
  const isOwner = accessQuery.data?.role === "owner";
  const canUpdate = permissions.has("members.update");
  const canRemove = permissions.has("members.remove");
  const key = ["workspace", workspaceId, "member-directory"];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.workspaceMembers(workspaceId, signal),
    enabled: mayRead,
  });
  const roles = useQuery({
    queryKey: ["workspace", workspaceId, "roles"],
    queryFn: ({ signal }) =>
      api.roles(workspaceId, signal).then((result) => result.data),
    enabled: mayRead && canUpdate,
  });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [change, setChange] = useState<Change>("role");
  const [nextRole, setNextRole] = useState("");
  const current = query.data?.find((member) => member.id === selectedId);
  const activeOwners =
    query.data?.filter(
      (member) =>
        member.role_key === "owner" &&
        member.status === "active" &&
        !member.suspended_at,
    ).length ?? 0;
  const targetIsOwner = current?.role_key === "owner";
  const soleActiveOwner = Boolean(
    targetIsOwner &&
    current?.status === "active" &&
    !current?.suspended_at &&
    activeOwners === 1,
  );
  const canManageTarget = Boolean(current && (!targetIsOwner || isOwner));
  const action = useMutation({
    mutationFn: async ({
      member,
      mode,
      role,
    }: {
      member: WorkspaceMember;
      mode: Change;
      role: string;
    }) => {
      if (mode === "remove") {
        await api.removeWorkspaceMember(workspaceId, member.id);
        return;
      }
      await api.updateWorkspaceMember(
        workspaceId,
        member.id,
        mode === "role"
          ? { role_key: role }
          : { status: mode === "suspend" ? "suspended" : "active" },
      );
    },
    onSuccess: async () => {
      setSelectedId("");
      await cache.invalidateQueries({ queryKey: key });
    },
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
        <LoadingState label="Checking member access" />
      </Page>
    );
  if (!mayRead)
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  const visible =
    query.data?.filter(
      (member) =>
        (filter === "" || member.status === filter) &&
        [member.display_name, member.email, member.role_key].some((value) =>
          value.toLowerCase().includes(search.trim().toLowerCase()),
        ),
    ) ?? [];
  const alternatives = (roles.data ?? []).filter(
    (role) =>
      role.is_system_role &&
      role.key !== current?.role_key &&
      (role.key !== "owner" || isOwner),
  );
  const enabled =
    canManageTarget &&
    (change === "remove"
      ? canRemove && !soleActiveOwner
      : canUpdate &&
        (change === "role"
          ? alternatives.some((role) => role.key === nextRole) &&
            !soleActiveOwner
          : change === "suspend"
            ? current?.status === "active" && !soleActiveOwner
            : current?.status === "suspended"));
  return (
    <Page>
      <PageHeader
        title="Members"
        description={`People, roles and current membership in ${workspace?.name ?? "this workspace"}.`}
        actions={
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            Refresh members
          </button>
        }
      />
      <Section
        title="Workspace directory"
        description="The directory includes active and suspended members. Removed memberships no longer appear."
      >
        <div className="member-filters">
          <label className="form-field">
            <span>Find a member</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Membership status</span>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              {[...new Set(query.data?.map((member) => member.status) ?? [])]
                .sort()
                .map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
            </select>
          </label>
          {permissions.has("members.invite") && (
            <Link
              href={`/w/${encodeURIComponent(workspaceSlug)}/settings`}
              className="button button-secondary"
            >
              Manage invitations in Settings
            </Link>
          )}
        </div>
        {query.isPending ? (
          <LoadingState label="Loading workspace members" />
        ) : query.isError ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            title="No members match"
            description="Try another search or membership status."
          />
        ) : (
          <>
            <p role="status" className="member-list-note">
              Matching members: {visible.length}
            </p>
            <ul className="member-results" aria-label="Workspace members">
              {visible.map((member) => (
                <li key={member.id}>
                  <div>
                    <h3>{member.display_name}</h3>
                    <p>{member.email}</p>
                  </div>
                  <div>
                    <span>{member.role_key.replaceAll("_", " ")}</span>
                    <StatusBadge status={member.status} />
                  </div>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      action.reset();
                      setSelectedId(member.id);
                      setChange("role");
                      setNextRole("");
                    }}
                  >
                    View {member.display_name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
      <Drawer
        title="Workspace member"
        description="Workspace access only. These actions do not change the person’s Core account or send an invitation."
        open={Boolean(current)}
        onOpenChange={(open) => {
          if (!open && !action.isPending) setSelectedId("");
        }}
      >
        {current && (
          <>
            <dl className="detail-list">
              <div>
                <dt>Name</dt>
                <dd>{current.display_name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{current.email}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>{current.role_key}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusBadge status={current.status} />
                </dd>
              </div>
              <div>
                <dt>Joined</dt>
                <dd>{formatDate(current.joined_at)}</dd>
              </div>
              {current.suspended_at && (
                <div>
                  <dt>Suspended</dt>
                  <dd>{formatDate(current.suspended_at)}</dd>
                </div>
              )}
            </dl>
            {soleActiveOwner && (
              <p>The workspace must retain an active owner.</p>
            )}
            {!canManageTarget && targetIsOwner && (
              <p>Only a workspace owner can change an owner’s membership.</p>
            )}
            {canManageTarget &&
              (canUpdate || canRemove) &&
              !soleActiveOwner && (
                <form
                  className="member-change"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (enabled && !action.isPending)
                      action.mutate({
                        member: current,
                        mode: change,
                        role: nextRole,
                      });
                  }}
                >
                  <label className="form-field">
                    <span>Membership action</span>
                    <select
                      value={change}
                      onChange={(event) => {
                        setChange(event.target.value as Change);
                        action.reset();
                      }}
                    >
                      <option value="role" disabled={!canUpdate}>
                        Change role
                      </option>
                      <option
                        value="suspend"
                        disabled={!canUpdate || current.status !== "active"}
                      >
                        Suspend workspace access
                      </option>
                      <option
                        value="restore"
                        disabled={!canUpdate || current.status !== "suspended"}
                      >
                        Restore workspace access
                      </option>
                      <option value="remove" disabled={!canRemove}>
                        Remove from workspace
                      </option>
                    </select>
                  </label>
                  {change === "role" && (
                    <>
                      {roles.isError && (
                        <ErrorState
                          error={roles.error}
                          onRetry={() => void roles.refetch()}
                        />
                      )}
                      <label className="form-field">
                        <span>New role</span>
                        <select
                          value={nextRole}
                          onChange={(event) => setNextRole(event.target.value)}
                          required
                        >
                          <option value="">Choose a role</option>
                          {alternatives.map((role) => (
                            <option value={role.key} key={role.id}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {change === "remove" && (
                    <p>
                      Removal revokes workspace membership. Rejoining requires a
                      new invitation.
                    </p>
                  )}
                  {action.isError && <ErrorState error={action.error} />}
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={!enabled || action.isPending}
                  >
                    {action.isPending ? "Saving…" : "Confirm membership change"}
                  </button>
                </form>
              )}
          </>
        )}
      </Drawer>
    </Page>
  );
}
