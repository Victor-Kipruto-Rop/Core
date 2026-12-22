"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { ConfirmDialog, Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type WorkspaceServiceAccount } from "@/lib/api/client";
import { useWorkspaceScope } from "./hooks";
import "./api-keys-page.css";

function ServiceAccountDirectory({
  id,
  slug,
  permissions,
}: {
  id: string;
  slug: string;
  permissions: Set<string>;
}) {
  const cache = useQueryClient();
  const key = ["workspace", id, "service-account-directory"];
  const [filter, setFilter] = useState("");
  const [scopeFilter, setScopeFilter] = useState("");
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [target, setTarget] = useState<WorkspaceServiceAccount | null>(null);
  const [notice, setNotice] = useState("");
  const create = useMutation({
    mutationFn: (
      input: Parameters<typeof api.createWorkspaceServiceAccount>[1],
    ) => api.createWorkspaceServiceAccount(id, input),
    onSuccess: () => {
      setDraft(null);
      setNotice("Service account created. No API key was issued.");
      void cache.invalidateQueries({ queryKey: key });
      void cache.invalidateQueries({
        queryKey: ["workspace", id, "api-key-service-accounts"],
      });
    },
  });
  const disable = useMutation({
    mutationFn: (accountId: string) =>
      api.disableWorkspaceServiceAccount(id, accountId),
    onSuccess: () => {
      setTarget(null);
      setNotice(
        "Service account disabled. Keys linked to it can no longer authenticate.",
      );
      void cache.invalidateQueries({ queryKey: key });
      void cache.invalidateQueries({
        queryKey: ["workspace", id, "api-key-service-accounts"],
      });
    },
    onError: () => setTarget(null),
  });
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.workspaceServiceAccounts(id, signal),
  });
  const canCreate = permissions.has("service_accounts.create");
  const canDisable = permissions.has("service_accounts.delete");
  const search = filter.trim().toLowerCase();
  const accounts = (list.data ?? []).filter((entry) =>
    [entry.name, entry.status, entry.external_client_id ?? ""].some((field) =>
      field.toLowerCase().includes(search),
    ),
  );
  const choices = [...permissions]
    .sort()
    .filter((scope) => scope.includes(scopeFilter.trim().toLowerCase()));
  const selected = [...(draft ?? [])].filter((scope) => permissions.has(scope));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate || create.isPending || selected.length === 0) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    const description = String(fields.get("description") ?? "").trim();
    if (name.length < 2) {
      const field = event.currentTarget.elements.namedItem("name");
      if (field instanceof HTMLInputElement) {
        field.setCustomValidity("Enter at least two non-space characters.");
        field.reportValidity();
      }
      return;
    }
    create.mutate({
      name,
      ...(description ? { description } : {}),
      permission_keys: selected,
    });
  }
  return (
    <Page>
      <PageHeader
        title="Service accounts"
        description="Give a workspace automation its own identity. A service account does not issue credentials by itself."
      />
      <Section title="Automation identities">
        <div className="key-toolbar">
          <label>
            Filter by name, identifier or status
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          {canCreate && (
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                create.reset();
                setScopeFilter("");
                setDraft(new Set());
                setNotice("");
              }}
            >
              Create service account
            </button>
          )}
        </div>
        {permissions.has("api_keys.read") && (
          <p className="key-note">
            Use{" "}
            <Link href={`/w/${encodeURIComponent(slug)}/api-keys`}>
              API keys
            </Link>{" "}
            to issue a key and link it to an active account.
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {disable.isError && <ErrorState error={disable.error} />}
        {list.isPending ? (
          <LoadingState label="Loading service accounts" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : accounts.length ? (
          <ul className="key-list">
            {accounts.map((account) => (
              <li key={account.id}>
                <div>
                  <h3>{account.name}</h3>
                  {account.description && (
                    <p className="key-note">{account.description}</p>
                  )}
                  <p className="key-note">
                    Identifier:{" "}
                    <code>{account.external_client_id ?? "Not assigned"}</code>
                  </p>
                </div>
                <div>
                  <StatusBadge status={account.status} />
                  <details>
                    <summary>
                      {account.permission_keys.length} permissions
                    </summary>
                    {account.permission_keys.length ? (
                      <ul>
                        {account.permission_keys.map((scope) => (
                          <li key={scope}>
                            <code>{scope}</code>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No permissions assigned.</p>
                    )}
                  </details>
                </div>
                {canDisable && account.status === "active" && (
                  <button
                    type="button"
                    className="button button-secondary"
                    aria-label={`Disable ${account.name}`}
                    onClick={() => {
                      disable.reset();
                      setTarget(account);
                      setNotice("");
                    }}
                  >
                    Disable
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={
              search ? "No matching service accounts" : "No service accounts"
            }
            description={
              search
                ? "Try another name, identifier or status."
                : "Create an identity when an automation needs independent access."
            }
          />
        )}
      </Section>
      <Drawer
        open={Boolean(draft && canCreate)}
        onOpenChange={(open) => {
          if (!open && !create.isPending) setDraft(null);
        }}
        title="Create service account"
        description="Choose the maximum permissions keys linked to this account may use."
      >
        <form className="key-editor" onSubmit={submit}>
          <label>
            Account name
            <input
              name="name"
              required
              minLength={2}
              maxLength={255}
              onInput={(event) => event.currentTarget.setCustomValidity("")}
              disabled={create.isPending}
            />
          </label>
          <label>
            Description (optional)
            <textarea
              name="description"
              maxLength={1000}
              rows={3}
              disabled={create.isPending}
            />
          </label>
          <fieldset disabled={create.isPending}>
            <legend>Permissions</legend>
            <label>
              Filter permissions
              <input
                type="search"
                value={scopeFilter}
                onChange={(event) => setScopeFilter(event.target.value)}
              />
            </label>
            <p className="key-note" aria-live="polite">
              {selected.length} selected
            </p>
            <div className="key-scopes">
              {choices.map((scope) => (
                <label key={scope}>
                  <input
                    type="checkbox"
                    checked={draft?.has(scope) ?? false}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setDraft((current) => {
                        if (!current) return null;
                        const next = new Set(current);
                        if (checked) next.add(scope);
                        else next.delete(scope);
                        return next;
                      });
                    }}
                  />
                  <code>{scope}</code>
                </label>
              ))}
              {!choices.length && (
                <p className="key-note">No matching permissions.</p>
              )}
            </div>
          </fieldset>
          {create.isError && <ErrorState error={create.error} />}
          <button
            type="submit"
            className="button button-primary"
            disabled={create.isPending || !selected.length}
          >
            {create.isPending ? "Creating…" : "Create account"}
          </button>
        </form>
      </Drawer>
      <ConfirmDialog
        open={Boolean(target && canDisable)}
        onOpenChange={(open) => {
          if (!open && !disable.isPending) setTarget(null);
        }}
        title="Disable service account?"
        description={`Keys linked to ${target?.name ?? "this account"} will stop working. This dashboard cannot re-enable it.`}
        confirmLabel="Disable account"
        pending={disable.isPending}
        onConfirm={() => {
          if (target && canDisable && !disable.isPending)
            disable.mutate(target.id);
        }}
      />
    </Page>
  );
}

export function ServiceAccountsPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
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
  if (
    !workspace ||
    !accessQuery.isSuccess ||
    !permissions.has("service_accounts.read")
  )
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return (
    <ServiceAccountDirectory
      key={workspace.id}
      id={workspace.id}
      slug={workspaceSlug}
      permissions={permissions}
    />
  );
}
