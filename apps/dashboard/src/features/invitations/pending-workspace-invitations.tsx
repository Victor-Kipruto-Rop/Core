"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, LoaderCircle } from "lucide-react";
import { api, type PendingWorkspaceInvitation } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { queryKeys } from "@/lib/query-keys";

export function PendingWorkspaceInvitations({
  invitations,
}: {
  invitations: PendingWorkspaceInvitation[];
}) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (invitationId: string) =>
      api.acceptPendingInvitation(invitationId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.pendingInvitations,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaces }),
      ]);
    },
    onError: (error) => {
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.pendingInvitations,
        });
      }
    },
  });
  const rejectMutation = useMutation({
    mutationFn: (invitationId: string) =>
      api.rejectPendingInvitation(invitationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.pendingInvitations,
      });
    },
    onError: (error) => {
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.pendingInvitations,
        });
      }
    },
  });

  return (
    <section aria-labelledby="pending-invitations-title">
      <h2 id="pending-invitations-title">Workspace invitations</h2>
      <div className="pending-invitation-list">
        {invitations.map((invitation) => {
          const accepting =
            mutation.isPending && mutation.variables === invitation.id;
          const rejecting =
            rejectMutation.isPending &&
            rejectMutation.variables === invitation.id;
          return (
            <article className="pending-invitation" key={invitation.id}>
              <span className="entry-icon">
                <Building2 aria-hidden="true" size={18} />
              </span>
              <div>
                <h3>{invitation.workspace_name}</h3>
                <p>
                  {invitation.role_name} · Invited by {invitation.invited_by}
                </p>
                <small>
                  Expires{" "}
                  <time dateTime={invitation.expires_at}>
                    {invitation.expires_at
                      .replace("T", " ")
                      .replace("+00:00", " UTC")
                      .replace("Z", " UTC")}
                  </time>
                </small>
              </div>
              <button
                className="button button-primary"
                disabled={mutation.isPending || rejectMutation.isPending}
                onClick={() => mutation.mutate(invitation.id)}
                type="button"
              >
                {accepting ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="spin"
                      size={15}
                    />
                    Accepting…
                  </>
                ) : (
                  "Review and accept"
                )}
              </button>
              <button
                className="button button-secondary"
                disabled={mutation.isPending || rejectMutation.isPending}
                onClick={() => rejectMutation.mutate(invitation.id)}
                type="button"
              >
                {rejecting ? "Rejecting…" : "Decline"}
              </button>
            </article>
          );
        })}
      </div>
      {mutation.isError && (
        <div className="inline-alert error-alert" role="alert">
          {errorMessage(mutation.error)}
        </div>
      )}
      {rejectMutation.isError && (
        <div className="inline-alert error-alert" role="alert">
          {errorMessage(rejectMutation.error)}
        </div>
      )}
    </section>
  );
}
