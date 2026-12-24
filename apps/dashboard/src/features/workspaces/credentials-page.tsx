"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "./hooks";
import "./credentials-page.css";

function StoreCredential({
  workspaceId,
  close,
  saved,
}: {
  workspaceId: string;
  close: () => void;
  saved: () => void;
}) {
  const secretField = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !secretField.current) return;
    const values = new FormData(event.currentTarget);
    const name = String(values.get("credentialName") ?? "").trim();
    const secret = secretField.current.value;
    if (!secret || name.length < 2) {
      const field = event.currentTarget.elements.namedItem("credentialName");
      if (field instanceof HTMLInputElement) {
        field.setCustomValidity("Enter at least two non-space characters.");
        field.reportValidity();
      }
      return;
    }
    secretField.current.value = "";
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError(null);
    try {
      await api.createCredential(
        workspaceId,
        { name, credential_type: "api_key", plaintext_value: secret },
        controller.signal,
      );
      if (!controller.signal.aborted) saved();
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
      title="Store an external API token"
      description="Core will save the token encrypted. Neither this page nor the API will show the value again."
    >
      <form
        className="credential-editor"
        onSubmit={(event) => void submit(event)}
      >
        <label>
          Credential name
          <input
            name="credentialName"
            onInput={(event) => event.currentTarget.setCustomValidity("")}
            required
            minLength={2}
            maxLength={255}
            disabled={pending}
            autoComplete="off"
          />
        </label>
        <label>
          Token
          <input
            ref={secretField}
            type="password"
            required
            maxLength={10000}
            disabled={pending}
            autoComplete="new-password"
            spellCheck={false}
          />
        </label>
        <small>
          For storage or cloud connector credentials, use the setup form for
          that source.
        </small>
        {error != null && <ErrorState error={error} />}
        <button
          type="submit"
          className="button button-primary"
          disabled={pending}
        >
          {pending ? "Storing…" : "Store credential"}
        </button>
      </form>
    </Drawer>
  );
}

function CredentialInventory({
  workspaceId,
  workspaceSlug,
  permissions,
}: {
  workspaceId: string;
  workspaceSlug: string;
  permissions: Set<string>;
}) {
  const cache = useQueryClient();
  const [search, setSearch] = useState("");
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const q = useQuery({
    queryKey: queryKeys.credentialMetadata(workspaceId),
    queryFn: ({ signal }) => api.credentialMetadata(workspaceId, signal),
  });
  const needle = search.trim().toLowerCase();
  const visible = (q.data ?? []).filter((entry) =>
    [entry.name, entry.credential_type, entry.status].some((value) =>
      value.toLowerCase().includes(needle),
    ),
  );
  const prefix = `/w/${encodeURIComponent(workspaceSlug)}`;
  function close() {
    setShow(false);
    requestAnimationFrame(() => opener.current?.focus());
  }
  return (
    <Page>
      <PageHeader
        title="Credentials"
        description="See which external credentials the workspace has stored, without exposing their values."
      />
      <Section title="Credential inventory">
        <div className="credential-toolbar">
          <label>
            Filter by name, type or status
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {permissions.has("credentials.create") && (
            <button
              type="button"
              className="button button-primary"
              ref={opener}
              onClick={() => {
                setNotice("");
                setShow(true);
              }}
            >
              Store API token
            </button>
          )}
        </div>
        <p className="credential-note">
          This list contains metadata only. A stored credential does not mean
          its provider connection has been tested.
        </p>
        {notice && <p role="status">{notice}</p>}
        {q.isPending ? (
          <LoadingState label="Loading credential metadata" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : visible.length ? (
          <ul className="credential-list">
            {visible.map((entry) => (
              <li key={entry.id}>
                <div>
                  <h3>{entry.name}</h3>
                  <code>{entry.credential_type}</code>
                </div>
                <StatusBadge status={entry.status} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={needle ? "No matching credentials" : "No active credentials"}
            description={
              needle
                ? "Try a different name, type or status."
                : "Credentials will appear when they are stored for this workspace."
            }
          />
        )}
      </Section>
      {(permissions.has("storage.connections.read") ||
        permissions.has("data_sources.read")) && (
        <Section title="Provider setup">
          <p className="credential-note">
            Manage the connection using its provider-specific form.
          </p>
          <div className="credential-links">
            {permissions.has("storage.connections.read") && (
              <Link
                className="button button-secondary"
                href={`${prefix}/storage`}
              >
                Storage connections
              </Link>
            )}
            {permissions.has("data_sources.read") && (
              <Link
                className="button button-secondary"
                href={`${prefix}/data-sources`}
              >
                Data sources
              </Link>
            )}
          </div>
        </Section>
      )}
      {show && permissions.has("credentials.create") && (
        <StoreCredential
          workspaceId={workspaceId}
          close={close}
          saved={() => {
            close();
            setNotice("Credential stored. Its value is not shown.");
            void cache.invalidateQueries({
              queryKey: queryKeys.credentialMetadata(workspaceId),
            });
          }}
        />
      )}
    </Page>
  );
}

export function CredentialsPage({ workspaceSlug }: { workspaceSlug: string }) {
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
    !permissions.has("credentials.read_metadata")
  )
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return (
    <CredentialInventory
      key={workspace.id}
      workspaceId={workspace.id}
      workspaceSlug={workspaceSlug}
      permissions={permissions}
    />
  );
}
