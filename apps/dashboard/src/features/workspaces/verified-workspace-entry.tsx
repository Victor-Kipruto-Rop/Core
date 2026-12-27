"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AuthExperience } from "@/components/auth/auth-experience";
import { ErrorState, LoadingState } from "@/components/ui/feedback";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { queryKeys } from "@/lib/query-keys";

export function VerifiedWorkspaceEntry({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const identity = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.me(signal),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  if (identity.isPending || !identity.isFetchedAfterMount)
    return (
      <main className="entry-page" id="main-content">
        <LoadingState label="Checking your account" />
      </main>
    );
  if (identity.isError) {
    if (identity.error instanceof ApiError && identity.error.status === 401)
      return <AuthExperience returnTo={pathname} />;
    if (
      identity.error instanceof ApiError &&
      identity.error.status === 403 &&
      /disabled|restricted|suspended/i.test(identity.error.message)
    )
      return <AuthExperience error="account_disabled" returnTo={pathname} />;
    return (
      <main className="entry-page" id="main-content">
        <ErrorState
          error={identity.error}
          onRetry={() => void identity.refetch()}
        />
      </main>
    );
  }
  if (!identity.data.email_verified)
    return (
      <AuthExperience error="email_verification_required" returnTo={pathname} />
    );
  return <>{children}</>;
}
