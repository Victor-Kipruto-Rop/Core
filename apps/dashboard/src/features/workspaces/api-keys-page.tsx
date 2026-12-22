"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ConfirmDialog, Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type WorkspaceApiKey } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { useWorkspaceScope } from "./hooks";
import "./api-keys-page.css";

const keysQuery = (id: string) => ["workspace", id, "api-key-inventory"];

function NewKey({
  workspaceId,
  permissions,
  showAccounts,
  close,
}: {
  workspaceId: string;
  permissions: string[];
  showAccounts: boolean;
  close: () => void;
}) {
  const cache = useQueryClient();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("");
  const [accountId, setAccountId] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  const accounts = useQuery({
    queryKey: ["workspace", workspaceId, "api-key-service-accounts"],
    queryFn: ({ signal }) => api.workspaceServiceAccounts(workspaceId, signal),
    enabled: showAccounts,
  });
  const active = (accounts.data ?? []).filter(
    (account) => account.status === "active",
  );
  const account = active.find((entry) => entry.id === accountId);
  const choices = accountId
    ? permissions.filter((key) => account?.permission_keys.includes(key))
    : permissions;
  const enabledScopes = selected.filter((key) => choices.includes(key));
  const shown = choices.filter((key) =>
    key.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      operation.current ||
      secret ||
      enabledScopes.length === 0 ||
      (accountId && !account)
    )
      return;
    const date = expiry ? new Date(expiry) : null;
    if (
      date &&
      (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())
    ) {
      setError(new Error("Choose an expiration date in the future."));
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    setError(null);
    try {
      const result = await api.createWorkspaceApiKey(
        workspaceId,
        {
          name: name.trim(),
          permission_keys: enabledScopes,
          ...(date ? { expires_at: date.toISOString() } : {}),
          ...(account ? { service_account_id: account.id } : {}),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSecret(result.key);
      void cache.invalidateQueries({ queryKey: keysQuery(workspaceId) });
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
      title={secret ? "Save your new API key" : "Create API key"}
      description={
        secret
          ? "This is the only time Core will show the full key. Store it in your secret manager before closing."
          : "Give this key only the permissions its automation needs."
      }
    >
      {secret ? (
        <div className="key-editor">
          <label>
            One-time API key
            <textarea
              readOnly
              autoComplete="off"
              spellCheck={false}
              value={secret}
              rows={3}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <button
            className="button button-primary"
            type="button"
            onClick={close}
          >
            I saved the key
          </button>
        </div>
      ) : (
        <form className="key-editor" onSubmit={(event) => void create(event)}>
          <label>
            Key name
            <input
              required
              minLength={2}
              maxLength={255}
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={pending}
            />
          </label>
          <label>
            Expires at (optional, your local time)
            <input
              type="datetime-local"
              value={expiry}
              onChange={(event) => setExpiry(event.target.value)}
              disabled={pending}
            />
          </label>
          {showAccounts && (
            <label>
              Service account (optional)
              <select
                value={accountId}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setSelected([]);
                }}
                disabled={pending || accounts.isPending || accounts.isError}
              >
                <option value="">
                  {accounts.isPending
                    ? "Loading service accounts"
                    : accounts.isError
                      ? "Service accounts unavailable"
                      : "No service account"}
                </option>
                {active.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset disabled={pending}>
            <legend>Permissions</legend>
            <label>
              Filter permissions
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </label>
            <p className="key-note" aria-live="polite">
              {enabledScopes.length} selected
            </p>
            <div className="key-scopes">
              {shown.map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={selected.includes(key)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelected((current) =>
                        checked
                          ? [...current, key]
                          : current.filter((entry) => entry !== key),
                      );
                    }}
                  />
                  <code>{key}</code>
                </label>
              ))}
              {shown.length === 0 && (
                <p className="key-note">No matching permissions.</p>
              )}
            </div>
          </fieldset>
          {error != null && <ErrorState error={error} />}
          <button
            className="button button-primary"
            disabled={
              pending || name.trim().length < 2 || enabledScopes.length === 0
            }
            type="submit"
          >
            {pending ? "Creating…" : "Create key"}
          </button>
        </form>
      )}
    </Drawer>
  );
}

function KeyInventory({
  workspaceId,
  permissions,
}: {
  workspaceId: string;
  permissions: Set<string>;
}) {
  const cache = useQueryClient();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const [target, setTarget] = useState<WorkspaceApiKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const list = useQuery({
    queryKey: keysQuery(workspaceId),
    queryFn: ({ signal }) => api.workspaceApiKeys(workspaceId, signal),
  });
  const mayCreate = permissions.has("api_keys.create");
  const mayRevoke = permissions.has("api_keys.revoke");
  const needle = filter.trim().toLowerCase();
  const rows = (list.data ?? []).filter((key) =>
    [key.name, key.key_prefix, key.status].some((field) =>
      field.toLowerCase().includes(needle),
    ),
  );
  async function revoke() {
    if (!target || !mayRevoke || busy) return;
    setBusy(true);
    setFailure(null);
    setNotice("");
    try {
      await api.revokeWorkspaceApiKey(workspaceId, target.id);
      setTarget(null);
      setNotice("API key revoked.");
      await cache.invalidateQueries({ queryKey: keysQuery(workspaceId) });
    } catch (error) {
      setTarget(null);
      setFailure(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <PageHeader
        title="API keys"
        description="Issue scoped keys for workspace automation and revoke access when a key is no longer needed."
      />
      <Section title="Key inventory">
        <div className="key-toolbar">
          <label>
            Filter by name, prefix or status
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          {mayCreate && (
            <button
              ref={opener}
              className="button button-primary"
              type="button"
              onClick={() => setCreating(true)}
            >
              Create API key
            </button>
          )}
        </div>
        {notice && <p role="status">{notice}</p>}
        {failure != null && <ErrorState error={failure} />}
        {list.isPending ? (
          <LoadingState label="Loading API keys" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={needle ? "No matching keys" : "No API keys"}
            description={
              needle
                ? "Try a different search."
                : "No unrevoked keys are available for this workspace."
            }
          />
        ) : (
          <ul className="key-list">
            {rows.map((key) => (
              <li key={key.id}>
                <div>
                  <h3>{key.name}</h3>
                  <code>{key.key_prefix}…</code>
                </div>
                <div>
                  <StatusBadge status={key.status} />
                  <p className="key-note">
                    Expires:{" "}
                    {key.expires_at
                      ? formatDate(key.expires_at)
                      : "No expiration"}{" "}
                    · Last used:{" "}
                    {key.last_used_at ? formatDate(key.last_used_at) : "Never"}
                  </p>
                  <details>
                    <summary>{key.permission_keys.length} permissions</summary>
                    <ul>
                      {key.permission_keys.map((entry) => (
                        <li key={entry}>
                          <code>{entry}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
                {mayRevoke && (
                  <button
                    className="button button-secondary"
                    type="button"
                    aria-label={`Revoke ${key.name}`}
                    onClick={() => setTarget(key)}
                  >
                    Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {creating && mayCreate && (
        <NewKey
          workspaceId={workspaceId}
          permissions={[...permissions].sort()}
          showAccounts={permissions.has("service_accounts.read")}
          close={() => {
            setCreating(false);
            requestAnimationFrame(() => opener.current?.focus());
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(target && mayRevoke)}
        onOpenChange={(open) => {
          if (!open && !busy) setTarget(null);
        }}
        title="Revoke API key?"
        description={`${target?.name ?? "This key"} will stop working. This action cannot be undone.`}
        confirmLabel="Revoke key"
        pending={busy}
        onConfirm={() => void revoke()}
      />
    </Page>
  );
}

export function ApiKeysPage({ workspaceSlug }: { workspaceSlug: string }) {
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
  if (!workspace || !accessQuery.isSuccess || !permissions.has("api_keys.read"))
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return (
    <KeyInventory
      key={workspace.id}
      workspaceId={workspace.id}
      permissions={permissions}
    />
  );
}
