"use client";

import { workspaceOnboardingPath } from "./workspace-entry-paths";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api, type WorkspaceCreatePayload } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { authNotify } from "@/lib/notifications/auth-events";
import { queryKeys } from "@/lib/query-keys";

const workspaceSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(100),
  slug: z
    .string()
    .trim()
    .min(2, "Enter at least 2 characters.")
    .max(100)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Use lowercase letters, numbers, and hyphens.",
    ),
  description: z.string().max(1000).optional(),
});

type WorkspaceForm = z.infer<typeof workspaceSchema>;

export function WorkspaceCreateForm({ onCancel }: { onCancel?: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<WorkspaceForm>({
    resolver: zodResolver(workspaceSchema),
    defaultValues: { name: "", slug: "", description: "" },
  });
  const mutation = useMutation({
    mutationFn: (values: WorkspaceCreatePayload) => api.createWorkspace(values),
    onSuccess: async (response) => {
      authNotify.emit("WORKSPACE_CREATED", {
        operationId: response.data.id,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      router.replace(workspaceOnboardingPath(response.data.slug));
    },
    onError: (error) => {
      const message = errorMessage(error);
      form.setError("root.server", { message });
    },
  });

  return (
    <form
      className="workspace-form"
      noValidate
      onSubmit={form.handleSubmit((values) =>
        mutation.mutate({
          ...values,
          description: values.description || null,
        }),
      )}
    >
      <label className="form-field">
        <span>
          Workspace name <b aria-hidden="true">*</b>
        </span>
        <input
          aria-describedby={
            form.formState.errors.name ? "workspace-name-error" : undefined
          }
          aria-invalid={Boolean(form.formState.errors.name)}
          autoComplete="organization"
          placeholder="Enter workspace name"
          {...form.register("name", {
            onChange: (event) => {
              const slug = event.target.value
                .toLowerCase()
                .normalize("NFKD")
                .replace(/[\u0300-\u036f]/g, "")
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "");
              form.setValue("slug", slug);
            },
          })}
        />
        {form.formState.errors.name && (
          <small id="workspace-name-error" role="alert">
            {form.formState.errors.name.message}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>
          Workspace URL slug <b aria-hidden="true">*</b>
        </span>
        <input
          aria-describedby={
            form.formState.errors.slug ? "workspace-slug-error" : undefined
          }
          aria-invalid={Boolean(form.formState.errors.slug)}
          autoComplete="off"
          placeholder="e.g. acme-data"
          {...form.register("slug")}
        />
        {form.formState.errors.slug && (
          <small id="workspace-slug-error" role="alert">
            {form.formState.errors.slug.message}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Description</span>
        <textarea
          aria-describedby={
            form.formState.errors.description
              ? "workspace-description-error"
              : undefined
          }
          aria-invalid={Boolean(form.formState.errors.description)}
          rows={3}
          placeholder="Briefly describe your workspace"
          {...form.register("description")}
        />
        {form.formState.errors.description && (
          <small id="workspace-description-error" role="alert">
            {form.formState.errors.description.message}
          </small>
        )}
      </label>
      {form.formState.errors.root?.server && (
        <p className="form-error" role="alert">
          {form.formState.errors.root.server.message}
        </p>
      )}
      <div className="form-actions">
        {onCancel && (
          <button
            className="button button-secondary"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        )}
        <button
          className="button button-primary"
          disabled={mutation.isPending}
          type="submit"
        >
          {mutation.isPending ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Building2 size={16} />
          )}
          Create workspace
        </button>
      </div>
    </form>
  );
}
