"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, LoaderCircle, RadioTower } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BrandLogo } from "@/components/branding/brand-logo";
import { AuthExperience } from "@/components/auth/auth-experience";
import { WorkspaceCreateForm } from "@/features/workspaces/workspace-create-form";
import { api } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { BRAND } from "@/lib/branding/brand-config";
import { queryKeys } from "@/lib/query-keys";
import styles from "./onboarding.module.css";

export function OnboardingEntryPage() {
  const router = useRouter();
  const identityQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.me(signal),
    retry: false,
  });
  const workspacesQuery = useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async ({ signal }) =>
      (await api.workspaces(undefined, signal)).data,
    enabled:
      identityQuery.isSuccess && identityQuery.data.email_verified === true,
  });
  const workspace =
    workspacesQuery.data?.length === 1 ? workspacesQuery.data[0] : undefined;
  const accessQuery = useQuery({
    queryKey: queryKeys.access(workspace?.id ?? ""),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.workspaceContext(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace),
  });

  useEffect(() => {
    if (identityQuery.isSuccess && !identityQuery.data.email_verified) {
      router.replace("/auth/verify");
      return;
    }
    if (!workspace || !accessQuery.isSuccess) return;
    router.replace(
      accessQuery.data.onboarding_completed
        ? `/w/${encodeURIComponent(workspace.slug)}/overview`
        : `/onboarding/${encodeURIComponent(workspace.slug)}`,
    );
  }, [
    accessQuery.data,
    accessQuery.isSuccess,
    identityQuery.data,
    identityQuery.isSuccess,
    router,
    workspace,
  ]);

  if (
    identityQuery.isPending ||
    (identityQuery.isSuccess &&
      identityQuery.data.email_verified === true &&
      workspacesQuery.isPending) ||
    (workspace && accessQuery.isPending)
  ) {
    return (
      <main className={styles.page} id="main-content">
        <div className={styles.loading} role="status">
          <LoaderCircle aria-hidden="true" className="spin" size={18} />
          {workspace ? "Resuming your setup" : "Preparing your workspace"}
        </div>
      </main>
    );
  }

  if (identityQuery.isError) {
    if (
      identityQuery.error instanceof ApiError &&
      identityQuery.error.status === 401
    ) {
      return <AuthExperience />;
    }
    return (
      <main className={styles.page} id="main-content">
        <section className={styles.error} role="alert">
          <h1>We couldn’t verify your account</h1>
          <p>{errorMessage(identityQuery.error)}</p>
          <button
            className="button button-secondary"
            onClick={() => void identityQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (identityQuery.data.email_verified !== true) {
    return (
      <main className={styles.page} id="main-content">
        <div className={styles.loading} role="status">
          Sending you to email verification
        </div>
      </main>
    );
  }

  if (workspacesQuery.isError) {
    return (
      <main className={styles.page} id="main-content">
        <section className={styles.error} role="alert">
          <h1>Your workspaces couldn’t be loaded</h1>
          <p>{errorMessage(workspacesQuery.error)}</p>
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

  if (accessQuery.isError) {
    return (
      <main className={styles.page} id="main-content">
        <section className={styles.error} role="alert">
          <h1>Workspace access couldn’t be checked</h1>
          <p>{errorMessage(accessQuery.error)}</p>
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

  const workspaces = workspacesQuery.data ?? [];
  if (workspaces.length > 1) {
    return (
      <main className={styles.page} id="main-content">
        <header className={styles.header}>
          <BrandLogo aria-hidden="true" />
          <span>{BRAND.name}</span>
        </header>
        <section className={styles.workspacePicker}>
          <p className={styles.kicker}>Your workspaces</p>
          <h1>Choose where to continue</h1>
          <p>
            Resume an unfinished setup or open a workspace you’ve completed.
          </p>
          <ul>
            {workspaces.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() =>
                    router.push(`/onboarding/${encodeURIComponent(item.slug)}`)
                  }
                  type="button"
                >
                  <span>{item.name}</span>
                  <ArrowRight aria-hidden="true" size={17} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page} id="main-content">
      <header className={styles.header}>
        <BrandLogo aria-hidden="true" />
        <span>{BRAND.name}</span>
        <span className={styles.verified}>
          <span aria-hidden="true" />
          Account verified
        </span>
      </header>
      <div className={styles.layout}>
        <section className={styles.formPanel}>
          <p className={styles.kicker}>Your first workspace</p>
          <h1>Let’s give your data a home.</h1>
          <p className={styles.intro}>
            Choose how you’ll work, then we’ll help connect your first source
            and build a pipeline.
          </p>
          <WorkspaceCreateForm />
          <p className={styles.privacy}>
            Workspace access is private to its members. You can invite people
            after setup.
          </p>
        </section>
        <aside aria-label="What you’ll set up" className={styles.map}>
          <div className={styles.mapHeading}>
            <RadioTower aria-hidden="true" size={17} />
            <span>Your data path</span>
          </div>
          <ol>
            <li>
              <span className={styles.node} aria-hidden="true" />
              <div>
                <strong>Source</strong>
                <small>Choose where data begins</small>
              </div>
            </li>
            <li>
              <span className={styles.node} aria-hidden="true" />
              <div>
                <strong>Pipeline</strong>
                <small>Shape a first workflow</small>
              </div>
            </li>
            <li>
              <span className={styles.node} aria-hidden="true" />
              <div>
                <strong>Destination</strong>
                <small>Decide where data lands</small>
              </div>
            </li>
          </ol>
          <p>Optional connections can be finished later.</p>
        </aside>
      </div>
    </main>
  );
}
