"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { api } from "@/lib/api/client";
import { useWorkspaceScope } from "./hooks";
import "./roles-page.css";

export function RolesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const [search, setSearch] = useState("");
  const workspaceId = workspace?.id ?? "";
  const canRead = Boolean(
    workspace && accessQuery.isSuccess && permissions.has("workspace.read"),
  );
  const roles = useQuery({
    queryKey: ["workspace", workspaceId, "roles"],
    enabled: canRead,
    queryFn: ({ signal }) => api.roles(workspaceId, signal),
  });
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Loading workspace access" />
      </Page>
    );
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() =>
            void (
              workspaceQuery.isError ? workspaceQuery : accessQuery
            ).refetch()
          }
        />
      </Page>
    );
  if (!canRead)
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  const needle = search.trim().toLowerCase();
  const rows = (roles.data?.data ?? []).filter((role) =>
    [
      role.name,
      role.key,
      role.description ?? "",
      ...(role.permission_keys ?? []),
    ].some((field) => field.toLowerCase().includes(needle)),
  );
  return (
    <Page>
      <PageHeader
        title="Roles"
        description="Compare the built-in roles and their permissions. To change someone’s role, open Members."
      />
      <Section title="System role catalog">
        {roles.isPending ? (
          <LoadingState label="Loading roles" />
        ) : roles.isError ? (
          <ErrorState
            error={roles.error}
            onRetry={() => void roles.refetch()}
          />
        ) : (
          <>
            <label className="role-filter">
              Filter roles by name or permission
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <p role="status" className="role-note">
              {rows.length} of {roles.data.data.length} roles · Your role:{" "}
              {accessQuery.data?.role ?? "Not assigned"}
            </p>
            {rows.length === 0 ? (
              <EmptyState
                title={needle ? "No matching roles" : "No system roles found"}
                description={
                  needle
                    ? "Try a different role or permission."
                    : "The API returned no built-in roles."
                }
              />
            ) : (
              <div className="role-list">
                {rows.map((role) => (
                  <details key={role.id}>
                    <summary>
                      <span>
                        {role.name}
                        {role.key === accessQuery.data?.role
                          ? " (your role)"
                          : ""}
                      </span>
                      <small>
                        {role.permission_keys
                          ? `${role.permission_keys.length} permissions`
                          : "Permissions unavailable"}
                      </small>
                    </summary>
                    {role.description && <p>{role.description}</p>}
                    {role.permission_keys?.length ? (
                      <ul aria-label={`${role.name} permissions`}>
                        {role.permission_keys.map((permission) => (
                          <li key={permission}>
                            <code>{permission}</code>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>
                        {role.permission_keys
                          ? "No permissions assigned."
                          : "The API did not return this role’s grants."}
                      </p>
                    )}
                  </details>
                ))}
              </div>
            )}
          </>
        )}
      </Section>
    </Page>
  );
}
