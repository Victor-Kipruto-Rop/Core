"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Building2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { BrandLogo } from "@/components/branding/brand-logo";
import { AuthExperience } from "@/components/auth/auth-experience";
import { PendingWorkspaceInvitations } from "@/features/invitations/pending-workspace-invitations";
import { FoundationReadiness } from "@/features/overview/foundation-readiness";
import { queryKeys } from "@/lib/query-keys";
import { BRAND } from "@/lib/branding/brand-config";

export default function Home() {
  const router = useRouter();
  const identityQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api.me(),
    retry: false,
  });
  const workspacesQuery = useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async ({ signal }) =>
      (await api.workspaces(undefined, signal)).data,
    enabled:
      identityQuery.isSuccess && identityQuery.data.email_verified === true,
  });
  const pendingInvitationsQuery = useQuery({
    queryKey: queryKeys.pendingInvitations,
    queryFn: async ({ signal }) => api.pendingInvitations(signal),
    enabled:
      identityQuery.isSuccess && identityQuery.data.email_verified === true,
  });
  const singleWorkspace = workspacesQuery.data?.[0];
  const accessQuery = useQuery({
    queryKey: queryKeys.access(singleWorkspace?.id ?? ""),
    queryFn: async ({ signal }) => {
      if (!singleWorkspace) throw new Error("Workspace not found.");
      return (await api.workspaceContext(singleWorkspace.id, signal)).data;
    },
    enabled: Boolean(
      singleWorkspace &&
      pendingInvitationsQuery.isSuccess &&
      pendingInvitationsQuery.data.length === 0,
    ),
  });
  useEffect(() => {
    if (identityQuery.isSuccess && !identityQuery.data.email_verified) {
      router.replace("/auth/verify");
    }
  }, [identityQuery.isSuccess, identityQuery.data, router]);

  useEffect(() => {
    if (
      singleWorkspace &&
      pendingInvitationsQuery.isSuccess &&
      pendingInvitationsQuery.data.length === 0 &&
      accessQuery.isSuccess
    ) {
      router.replace(
        accessQuery.data.onboarding_completed
          ? `/w/${encodeURIComponent(singleWorkspace.slug)}/overview`
          : `/onboarding/${encodeURIComponent(singleWorkspace.slug)}`,
      );
    }
  }, [
    accessQuery.data,
    accessQuery.isSuccess,
    pendingInvitationsQuery.data,
    pendingInvitationsQuery.isSuccess,
    router,
    singleWorkspace,
    workspacesQuery.data,
  ]);
  useEffect(() => {
    if (
      workspacesQuery.isSuccess &&
      workspacesQuery.data.length === 0 &&
      pendingInvitationsQuery.isSuccess &&
      pendingInvitationsQuery.data.length === 0
    ) {
      router.replace("/onboarding");
    }
  }, [
    pendingInvitationsQuery.data,
    pendingInvitationsQuery.isSuccess,
    router,
    workspacesQuery.data,
    workspacesQuery.isSuccess,
  ]);

  if (
    identityQuery.isPending ||
    (identityQuery.isSuccess &&
      identityQuery.data.email_verified === true &&
      (workspacesQuery.isPending ||
        pendingInvitationsQuery.isPending ||
        (singleWorkspace &&
          pendingInvitationsQuery.isSuccess &&
          pendingInvitationsQuery.data.length === 0 &&
          accessQuery.isPending)))
  ) {
    return (
      <main className="entry-page" id="main-content">
        <div className="entry-loading" role="status">
          <LoaderCircle className="spin" size={20} /> Checking your workspace
          access…
        </div>
      </main>
    );
  }

  if (identityQuery.isError) {
    const needsSignIn =
      identityQuery.error instanceof ApiError &&
      identityQuery.error.status === 401;
    if (needsSignIn) return <AuthExperience />;
    if (
      identityQuery.error instanceof ApiError &&
      identityQuery.error.status === 403 &&
      /disabled|restricted|suspended/i.test(identityQuery.error.message)
    ) {
      return <AuthExperience error="account_disabled" />;
    }
    return (
      <main className="entry-page" id="main-content">
        <FoundationReadiness />
        <section
          aria-labelledby="session-error-title"
          className="entry-card entry-session-error"
        >
          <div className="entry-brand">
            <span className="brand-mark">
              <BrandLogo aria-hidden="true" />
            </span>
            <span>{BRAND.name}</span>
          </div>
          <p className="eyebrow">Workspace console</p>
          <h1 id="session-error-title">We couldn’t verify your session</h1>
          <p className="entry-description">
            {errorMessage(identityQuery.error)}
          </p>
          <Link
            className="entry-secondary-link entry-session-action"
            href="/demo"
          >
            Explore the interactive demonstration
            <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </section>
      </main>
    );
  }

  if (identityQuery.isSuccess && !identityQuery.data.email_verified) {
    return (
      <main className="entry-page" id="main-content">
        <div className="entry-loading" role="status">
          Redirecting to email verification…
        </div>
      </main>
    );
  }

  if (workspacesQuery.isError) {
    return (
      <main className="entry-page" id="main-content">
        <FoundationReadiness />
        <section className="entry-card">
          <p className="eyebrow">Workspace console</p>
          <h1>Workspace list unavailable</h1>
          <p className="entry-description">
            {errorMessage(workspacesQuery.error)}
          </p>
          <button
            className="button button-secondary"
            onClick={() => void workspacesQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  const workspaces = workspacesQuery.data ?? [];
  const invitations = pendingInvitationsQuery.data ?? [];

  if (pendingInvitationsQuery.isError) {
    return (
      <main className="entry-page" id="main-content">
        <FoundationReadiness />
        <section className="entry-card">
          <p className="eyebrow">Workspace invitations</p>
          <h1>Invitations could not be checked</h1>
          <p className="entry-description">
            {errorMessage(pendingInvitationsQuery.error)}
          </p>
          <button
            className="button button-secondary"
            onClick={() => void pendingInvitationsQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (singleWorkspace && accessQuery.isError) {
    return (
      <main className="entry-page" id="main-content">
        <FoundationReadiness />
        <section className="entry-card">
          <p className="eyebrow">Workspace access</p>
          <h1>Workspace setup status unavailable</h1>
          <p className="entry-description">{errorMessage(accessQuery.error)}</p>
          <button
            className="button button-secondary"
            onClick={() => void accessQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (invitations.length > 0) {
    return (
      <main className="entry-page" id="main-content">
        <section className="workspace-picker-card">
          <div className="entry-brand">
            <span className="brand-mark">
              <BrandLogo aria-hidden="true" />
            </span>
            <span>{BRAND.name}</span>
          </div>
          <p className="eyebrow">Resolve workspace access</p>
          <h1>Review your invitations</h1>
          <p className="entry-description">
            Accept an invitation to join a workspace, or continue to one where
            you already have access.
          </p>
          <PendingWorkspaceInvitations invitations={invitations} />
          {workspaces.length > 0 && (
            <section aria-labelledby="existing-workspaces-title">
              <h2 id="existing-workspaces-title">Existing workspaces</h2>
              <div className="workspace-choice-list">
                {workspaces.map((workspace) => (
                  <button
                    className="workspace-choice"
                    key={workspace.id}
                    onClick={() =>
                      router.push(
                        `/onboarding/${encodeURIComponent(workspace.slug)}`,
                      )
                    }
                    type="button"
                  >
                    <span className="workspace-choice-mark">
                      {workspace.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span>
                      <strong>{workspace.name}</strong>
                      <small>{workspace.description || workspace.slug}</small>
                    </span>
                    <ArrowRight aria-hidden="true" size={16} />
                  </button>
                ))}
              </div>
            </section>
          )}
          <Link className="button button-secondary" href="/workspaces/new">
            <Building2 aria-hidden="true" size={16} /> Create workspace
          </Link>
        </section>
      </main>
    );
  }

  if (workspaces.length === 1) {
    return (
      <main className="entry-page" id="main-content">
        <div className="entry-loading" role="status">
          Opening {workspaces[0].name}…
        </div>
      </main>
    );
  }

  if (workspaces.length > 1) {
    return (
      <main className="entry-page" id="main-content">
        <section className="workspace-picker-card">
          <div className="entry-brand">
            <span className="brand-mark">
              <BrandLogo aria-hidden="true" />
            </span>
            <span>{BRAND.name}</span>
          </div>
          <p className="eyebrow">Select a workspace</p>
          <h1>Your workspaces</h1>
          <p className="entry-description">
            Choose a workspace where you have active membership.
          </p>
          <div className="workspace-choice-list">
            {workspaces.map((workspace) => (
              <button
                className="workspace-choice"
                key={workspace.id}
                onClick={() =>
                  router.push(
                    `/onboarding/${encodeURIComponent(workspace.slug)}`,
                  )
                }
                type="button"
              >
                <span className="workspace-choice-mark">
                  {workspace.name.slice(0, 1).toUpperCase()}
                </span>
                <span>
                  <strong>{workspace.name}</strong>
                  <small>{workspace.description || workspace.slug}</small>
                </span>
                <ArrowRight aria-hidden="true" size={16} />
              </button>
            ))}
          </div>
          <Link className="button button-secondary" href="/workspaces/new">
            <Building2 aria-hidden="true" size={16} /> Create workspace
          </Link>
          <Link className="entry-secondary-link" href="/demo">
            Explore the interactive demonstration
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="entry-page" id="main-content">
      <div className="entry-loading" role="status">
        Opening your onboarding…
      </div>
    </main>
  );
}
