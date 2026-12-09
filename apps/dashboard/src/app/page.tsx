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
import { WorkspaceCreateForm } from "@/features/workspaces/workspace-create-form";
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
    enabled: identityQuery.isSuccess,
  });
  useEffect(() => {
    if (workspacesQuery.data?.length === 1) {
      router.replace(
        `/w/${encodeURIComponent(workspacesQuery.data[0].slug)}/overview`,
      );
    }
  }, [router, workspacesQuery.data]);

  if (
    identityQuery.isPending ||
    (identityQuery.isSuccess && workspacesQuery.isPending)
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
    return (
      <main className="entry-page" id="main-content">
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

  if (workspacesQuery.isError) {
    return (
      <main className="entry-page" id="main-content">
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
                    `/w/${encodeURIComponent(workspace.slug)}/overview`,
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
      <section className="workspace-picker-card">
        <div className="entry-brand">
          <span className="brand-mark">
            <BrandLogo aria-hidden="true" />
          </span>
          <span>{BRAND.name}</span>
        </div>
        <p className="eyebrow">Get started</p>
        <h1>Create your first workspace</h1>
        <p className="entry-description">
          Workspaces isolate platform metadata and access. Create one to begin.
        </p>
        <WorkspaceCreateForm />
      </section>
    </main>
  );
}
