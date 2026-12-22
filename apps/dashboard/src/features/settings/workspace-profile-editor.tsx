"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import { api, type Workspace } from "@/lib/api/client";
import { notify } from "@/lib/notifications";

export function WorkspaceProfileEditor({
  workspace,
  canEdit,
  onSaved,
}: {
  workspace: Workspace;
  canEdit: boolean;
  onSaved: (workspace: Workspace) => void;
}) {
  const [name, setName] = useState(workspace.name);
  const [description, setDescription] = useState(workspace.description ?? "");
  const update = useMutation({
    mutationFn: () =>
      api.updateWorkspaceProfile(workspace.id, {
        name: name.trim(),
        description: description.trim() || null,
      }),
    onSuccess: ({ data }) => {
      onSaved(data);
      notify.success("Workspace profile saved.");
    },
  });
  const changed =
    name.trim() !== workspace.name ||
    (description.trim() || null) !== (workspace.description ?? null);
  return (
    <Section
      title="Workspace profile"
      description="This name and description are shared with members. Changing them does not change the workspace URL or your login."
    >
      {canEdit ? (
        <>
          <form
            className="workspace-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (changed && name.trim().length >= 2 && !update.isPending)
                update.mutate();
            }}
          >
            <label className="form-field">
              <span>Workspace name</span>
              <input
                required
                minLength={2}
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Workspace description (optional)</span>
              <textarea
                maxLength={1000}
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <button
              className="button button-primary"
              type="submit"
              disabled={!changed || name.trim().length < 2 || update.isPending}
            >
              {update.isPending ? "Saving…" : "Save workspace profile"}
            </button>
          </form>
          {update.isError && <ErrorState error={update.error} />}
        </>
      ) : (
        <dl className="detail-list">
          <div>
            <dt>Workspace name</dt>
            <dd>{workspace.name}</dd>
          </div>
          <div>
            <dt>Workspace description</dt>
            <dd>{workspace.description || "No description provided"}</dd>
          </div>
          <div>
            <dt>Editing</dt>
            <dd>Your workspace role cannot change this profile.</dd>
          </div>
        </dl>
      )}
    </Section>
  );
}
