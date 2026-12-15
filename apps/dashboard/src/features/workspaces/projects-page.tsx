"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import {
  api,
  type Project,
  type ProjectEnvironmentName,
} from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { useActiveProjectContext } from "./active-project";
import { useWorkspaceScope } from "./hooks";
import styles from "./projects-page.module.css";

const ENVIRONMENT_NAMES: ProjectEnvironmentName[] = [
  "development",
  "staging",
  "production",
];

function nullableInteger(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error("Resource limits must be positive whole numbers or blank.");
  }
  return parsed;
}

function projectName(project: Project) {
  return project.status === "archived"
    ? `${project.name} (archived)`
    : project.name;
}

function isProjectRole(value: string): value is "admin" | "editor" | "viewer" {
  return value === "admin" || value === "editor" || value === "viewer";
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function ProjectsPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const {
    projectId: selectedProjectId,
    environment: selectedEnvironment,
    setProjectContext,
    setProjectId: setSelectedProjectId,
    setEnvironment: setSelectedEnvironment,
  } = useActiveProjectContext(workspace?.id ?? workspaceSlug);
  const [projectNameInput, setProjectNameInput] = useState("");
  const [projectDescriptionInput, setProjectDescriptionInput] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [environmentConfig, setEnvironmentConfig] = useState("{}");
  const [cpuMillis, setCpuMillis] = useState("");
  const [memoryMb, setMemoryMb] = useState("");
  const [storageMb, setStorageMb] = useState("");
  const [maxConcurrentRuns, setMaxConcurrentRuns] = useState("");
  const [variableName, setVariableName] = useState("");
  const [variableValue, setVariableValue] = useState("");
  const [memberId, setMemberId] = useState("");
  const [memberRole, setMemberRole] = useState<"admin" | "editor" | "viewer">(
    "viewer",
  );
  const [confirmation, setConfirmation] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "projects",
      { includeArchived: true },
    ],
    queryFn: ({ signal }) =>
      workspace
        ? api.projects(workspace.id, signal, true)
        : Promise.resolve([]),
    enabled: Boolean(workspace && permissions.has("projects.read")),
  });
  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data],
  );
  const selectedProject = projects.find(
    (project) => project.id === selectedProjectId,
  );
  const environmentsQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id ?? workspaceSlug,
      "project",
      selectedProjectId,
      "environments",
    ],
    queryFn: () => {
      if (!workspace || !selectedProjectId) {
        throw new Error("Select a project to load its environments.");
      }
      return api.projectEnvironments(workspace.id, selectedProjectId);
    },
    enabled: Boolean(workspace && selectedProjectId),
  });
  const environments = environmentsQuery.data ?? [];
  const environment = environments.find(
    (item) => item.name === selectedEnvironment,
  );
  const canManageProject =
    selectedProject?.access_role === "admin" ||
    selectedProject?.access_role === "editor";
  const canManageMembers =
    selectedProject?.access_role === "admin" && permissions.has("members.read");
  const canArchiveProject = selectedProject?.access_role === "admin";
  const canManageEnvironment =
    canManageProject && selectedProject?.status === "active";
  const membersQuery = useQuery({
    queryKey: ["workspace", workspace?.id, "members"],
    queryFn: ({ signal }) =>
      workspace
        ? api.workspaceMembers(workspace.id, signal)
        : Promise.resolve([]),
    enabled: Boolean(
      workspace && canManageMembers && permissions.has("members.read"),
    ),
  });
  const projectMembersQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id,
      "project",
      selectedProjectId,
      "members",
    ],
    queryFn: ({ signal }) => {
      if (!workspace || !selectedProjectId) {
        throw new Error("Select a project to load access grants.");
      }
      return api.projectMembers(workspace.id, selectedProjectId, signal);
    },
    enabled: Boolean(workspace && selectedProjectId && canManageMembers),
  });
  const variablesQuery = useQuery({
    queryKey: [
      "workspace",
      workspace?.id,
      "project",
      selectedProjectId,
      "environment",
      environment?.id,
      "variables",
    ],
    queryFn: ({ signal }) => {
      if (!workspace || !environment) {
        throw new Error("Select an environment to load its variables.");
      }
      return api.projectEnvironmentVariables(
        workspace.id,
        environment.id,
        signal,
      );
    },
    enabled: Boolean(workspace && environment),
  });

  useEffect(() => {
    if (!workspace || projects.length === 0) return;
    const available = projects.find(
      (project) => project.id === selectedProjectId,
    );
    const initial =
      available ?? projects.find((project) => project.status === "active");
    if (initial && initial.id !== selectedProjectId) {
      setProjectContext(initial.id, selectedEnvironment);
    }
  }, [
    projects,
    selectedEnvironment,
    selectedProjectId,
    setProjectContext,
    workspace,
  ]);

  useEffect(() => {
    if (!selectedProject) return;
    setProjectNameInput(selectedProject.name);
    setProjectDescriptionInput(selectedProject.description ?? "");
    setConfirmation("");
  }, [selectedProject]);

  useEffect(() => {
    if (!environment) return;
    setEnvironmentConfig(JSON.stringify(environment.configuration, null, 2));
    setCpuMillis(environment.cpu_millis?.toString() ?? "");
    setMemoryMb(environment.memory_mb?.toString() ?? "");
    setStorageMb(environment.storage_mb?.toString() ?? "");
    setMaxConcurrentRuns(environment.max_concurrent_runs?.toString() ?? "");
  }, [environment]);

  const projectQueryKey = useMemo(
    () => ["workspace", workspace?.id ?? workspaceSlug, "projects"],
    [workspace?.id, workspaceSlug],
  );
  const clearFeedback = () => {
    setFormError(null);
    setStatusMessage(null);
  };
  const handleError = (error: unknown) => {
    setFormError(errorMessage(error));
    setStatusMessage(null);
  };
  const invalidateProjectData = async (projectId?: string) => {
    await queryClient.invalidateQueries({ queryKey: projectQueryKey });
    if (projectId) {
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspace?.id, "project", projectId],
      });
    }
  };

  const createProjectMutation = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("Workspace is unavailable.");
      return api.createProject(workspace.id, {
        name: newProjectName,
        description: newProjectDescription || null,
      });
    },
    onSuccess: async (response) => {
      clearFeedback();
      setNewProjectName("");
      setNewProjectDescription("");
      setProjectContext(response.data.id, "development");
      setStatusMessage(
        "Project created with development, staging, and production environments.",
      );
      await invalidateProjectData(response.data.id);
    },
    onError: handleError,
  });
  const updateProjectMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.updateProject(workspace.id, selectedProject.id, {
        name: projectNameInput,
        description: projectDescriptionInput || null,
      });
    },
    onSuccess: async () => {
      clearFeedback();
      setStatusMessage("Project settings saved.");
      await invalidateProjectData(selectedProject?.id);
    },
    onError: handleError,
  });
  const archiveProjectMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.archiveProject(workspace.id, selectedProject.id);
    },
    onSuccess: async () => {
      clearFeedback();
      setStatusMessage(
        "Project archived. Its configuration and audit history are retained.",
      );
      await invalidateProjectData(selectedProject?.id);
    },
    onError: handleError,
  });
  const restoreProjectMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.restoreProject(workspace.id, selectedProject.id);
    },
    onSuccess: async () => {
      clearFeedback();
      setStatusMessage("Project restored.");
      await invalidateProjectData(selectedProject?.id);
    },
    onError: handleError,
  });
  const deleteProjectMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.deleteProject(workspace.id, selectedProject.id);
    },
    onSuccess: async () => {
      const deletedId = selectedProject?.id;
      clearFeedback();
      setSelectedProjectId("");
      setConfirmation("");
      setStatusMessage(
        "Project and its environments were permanently deleted.",
      );
      await invalidateProjectData(deletedId);
    },
    onError: handleError,
  });
  const updateEnvironmentMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !environment) throw new Error("Select an environment.");
      const configuration: unknown = JSON.parse(environmentConfig);
      if (!isJsonObject(configuration)) {
        throw new Error("Environment configuration must be a JSON object.");
      }
      return api.updateProjectEnvironment(workspace.id, environment.id, {
        configuration,
        cpu_millis: nullableInteger(cpuMillis),
        memory_mb: nullableInteger(memoryMb),
        storage_mb: nullableInteger(storageMb),
        max_concurrent_runs: nullableInteger(maxConcurrentRuns),
      });
    },
    onSuccess: async () => {
      clearFeedback();
      setStatusMessage("Environment configuration and resource limits saved.");
      await queryClient.invalidateQueries({
        queryKey: [
          "workspace",
          workspace?.id,
          "project",
          selectedProjectId,
          "environments",
        ],
      });
    },
    onError: handleError,
  });
  const setVariableMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !environment) throw new Error("Select an environment.");
      return api.setProjectEnvironmentVariable(
        workspace.id,
        environment.id,
        variableName,
        variableValue,
      );
    },
    onSuccess: async () => {
      clearFeedback();
      setVariableName("");
      setVariableValue("");
      setStatusMessage("Environment variable encrypted and saved.");
      await queryClient.invalidateQueries({
        queryKey: [
          "workspace",
          workspace?.id,
          "project",
          selectedProjectId,
          "environment",
          environment?.id,
          "variables",
        ],
      });
    },
    onError: handleError,
  });
  const deleteVariableMutation = useMutation({
    mutationFn: (name: string) => {
      if (!workspace || !environment) throw new Error("Select an environment.");
      return api.deleteProjectEnvironmentVariable(
        workspace.id,
        environment.id,
        name,
      );
    },
    onSuccess: async () => {
      setStatusMessage("Environment variable removed.");
      await queryClient.invalidateQueries({
        queryKey: [
          "workspace",
          workspace?.id,
          "project",
          selectedProjectId,
          "environment",
          environment?.id,
          "variables",
        ],
      });
    },
    onError: handleError,
  });
  const setProjectMemberMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.setProjectMember(workspace.id, selectedProject.id, {
        membership_id: memberId,
        role: memberRole,
      });
    },
    onSuccess: async () => {
      clearFeedback();
      setMemberId("");
      setStatusMessage("Project access updated.");
      await queryClient.invalidateQueries({
        queryKey: [
          "workspace",
          workspace?.id,
          "project",
          selectedProjectId,
          "members",
        ],
      });
    },
    onError: handleError,
  });
  const removeProjectMemberMutation = useMutation({
    mutationFn: (membershipId: string) => {
      if (!workspace || !selectedProject) throw new Error("Select a project.");
      return api.removeProjectMember(
        workspace.id,
        selectedProject.id,
        membershipId,
      );
    },
    onSuccess: async () => {
      setStatusMessage("Project access removed.");
      await queryClient.invalidateQueries({
        queryKey: [
          "workspace",
          workspace?.id,
          "project",
          selectedProjectId,
          "members",
        ],
      });
    },
    onError: handleError,
  });

  if (!workspace) {
    return (
      <Page>
        <LoadingState label="Loading workspace projects" />
      </Page>
    );
  }
  if (accessQuery.isPending) {
    return (
      <Page>
        <LoadingState label="Loading projects" />
      </Page>
    );
  }
  if (accessQuery.isError) {
    return (
      <Page>
        <ErrorState
          error={accessQuery.error}
          onRetry={() => void accessQuery.refetch()}
        />
      </Page>
    );
  }
  if (!permissions.has("projects.read")) {
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  }
  if (projectsQuery.isPending) {
    return (
      <Page>
        <LoadingState label="Loading projects" />
      </Page>
    );
  }
  if (projectsQuery.isError) {
    return (
      <Page>
        <ErrorState
          error={projectsQuery.error}
          onRetry={() => void projectsQuery.refetch()}
        />
      </Page>
    );
  }

  const createProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    createProjectMutation.mutate();
  };
  const updateProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    updateProjectMutation.mutate();
  };
  const updateEnvironment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    updateEnvironmentMutation.mutate();
  };
  const setVariable = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    setVariableMutation.mutate();
  };
  const setProjectMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    setProjectMemberMutation.mutate();
  };

  return (
    <Page>
      <PageHeader
        title="Projects and environments"
        description="Manage workspace projects, access, environment configuration, secrets, and resource limits."
      />
      {formError && (
        <p className={styles.feedbackError} role="alert">
          {formError}
        </p>
      )}
      {statusMessage && (
        <p className={styles.feedbackSuccess} role="status">
          {statusMessage}
        </p>
      )}

      <Section
        title="Project selection"
        description="Switch the active project to manage its settings and deployment environments."
      >
        {projects.length > 0 ? (
          <label className="form-field">
            <span>Active project</span>
            <select
              aria-label="Active project"
              onChange={(event) => {
                const id = event.target.value;
                setProjectContext(id, "development");
              }}
              value={selectedProjectId}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {projectName(project)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <EmptyState
            title="No projects yet"
            description="Create a project to get dedicated development, staging, and production environments."
          />
        )}
      </Section>

      {permissions.has("projects.create") && (
        <Section
          title="Create project"
          description="Each project starts with development, staging, and production environments."
        >
          <form className={styles.form} onSubmit={createProject}>
            <label className="form-field">
              <span>Project name</span>
              <input
                maxLength={100}
                minLength={2}
                onChange={(event) => setNewProjectName(event.target.value)}
                required
                value={newProjectName}
              />
            </label>
            <label className="form-field">
              <span>Description</span>
              <textarea
                maxLength={1000}
                onChange={(event) =>
                  setNewProjectDescription(event.target.value)
                }
                rows={3}
                value={newProjectDescription}
              />
            </label>
            <button
              className="button button-primary"
              disabled={createProjectMutation.isPending}
              type="submit"
            >
              {createProjectMutation.isPending ? "Creating…" : "Create project"}
            </button>
          </form>
        </Section>
      )}

      {selectedProject && (
        <>
          <Section
            title="Project settings"
            description={`Access role: ${selectedProject.access_role ?? "read-only"}.`}
            action={
              selectedProject.status === "active" ? (
                <button
                  className="button button-secondary"
                  disabled={
                    !canArchiveProject || archiveProjectMutation.isPending
                  }
                  onClick={() => archiveProjectMutation.mutate()}
                  type="button"
                >
                  {archiveProjectMutation.isPending
                    ? "Archiving…"
                    : "Archive project"}
                </button>
              ) : (
                <button
                  className="button button-primary"
                  disabled={
                    !canArchiveProject || restoreProjectMutation.isPending
                  }
                  onClick={() => restoreProjectMutation.mutate()}
                  type="button"
                >
                  {restoreProjectMutation.isPending
                    ? "Restoring…"
                    : "Restore project"}
                </button>
              )
            }
          >
            <form className={styles.form} onSubmit={updateProject}>
              <label className="form-field">
                <span>Project name</span>
                <input
                  maxLength={100}
                  minLength={2}
                  onChange={(event) => setProjectNameInput(event.target.value)}
                  required
                  value={projectNameInput}
                />
              </label>
              <label className="form-field">
                <span>Description</span>
                <textarea
                  maxLength={1000}
                  onChange={(event) =>
                    setProjectDescriptionInput(event.target.value)
                  }
                  rows={3}
                  value={projectDescriptionInput}
                />
              </label>
              <button
                className="button button-primary"
                disabled={
                  !canManageProject ||
                  selectedProject.status !== "active" ||
                  updateProjectMutation.isPending
                }
                type="submit"
              >
                {updateProjectMutation.isPending ? "Saving…" : "Save project"}
              </button>
            </form>
            {selectedProject.access_role === "admin" && (
              <div className={styles.dangerZone}>
                <h3>Permanently delete project</h3>
                <p>
                  This also deletes its environments and encrypted variables.
                  Project audit history is retained.
                </p>
                <label className="form-field">
                  <span>Type DELETE to confirm</span>
                  <input
                    autoComplete="off"
                    onChange={(event) => setConfirmation(event.target.value)}
                    value={confirmation}
                  />
                </label>
                <button
                  className="button button-danger"
                  disabled={
                    confirmation !== "DELETE" || deleteProjectMutation.isPending
                  }
                  onClick={() => deleteProjectMutation.mutate()}
                  type="button"
                >
                  {deleteProjectMutation.isPending
                    ? "Deleting…"
                    : "Delete project"}
                </button>
              </div>
            )}
          </Section>

          {selectedProject.status === "active" && canManageMembers && (
            <Section
              title="Project access"
              description="Grant project-specific admin, editor, or viewer access to active workspace members."
            >
              {membersQuery.isError || projectMembersQuery.isError ? (
                <ErrorState
                  error={membersQuery.error ?? projectMembersQuery.error}
                  onRetry={() => {
                    void membersQuery.refetch();
                    void projectMembersQuery.refetch();
                  }}
                />
              ) : (
                <>
                  <form className={styles.form} onSubmit={setProjectMember}>
                    <label className="form-field">
                      <span>Workspace member</span>
                      <select
                        onChange={(event) => setMemberId(event.target.value)}
                        required
                        value={memberId}
                      >
                        <option value="">Select a member</option>
                        {(membersQuery.data ?? [])
                          .filter((member) => member.status === "active")
                          .map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.display_name} ({member.email})
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="form-field">
                      <span>Project role</span>
                      <select
                        onChange={(event) => {
                          const role = event.target.value;
                          if (isProjectRole(role)) setMemberRole(role);
                        }}
                        value={memberRole}
                      >
                        <option value="viewer">Viewer</option>
                        <option value="editor">Editor</option>
                        <option value="admin">Admin</option>
                      </select>
                    </label>
                    <button
                      className="button button-primary"
                      disabled={!memberId || setProjectMemberMutation.isPending}
                      type="submit"
                    >
                      {setProjectMemberMutation.isPending
                        ? "Saving…"
                        : "Grant access"}
                    </button>
                  </form>
                  <ul className={styles.list}>
                    {(projectMembersQuery.data ?? []).map((member) => (
                      <li key={member.membership_id}>
                        <span>
                          <strong>{member.display_name}</strong> ·{" "}
                          {member.email} · {member.role}
                        </span>
                        <button
                          className="button button-secondary"
                          disabled={removeProjectMemberMutation.isPending}
                          onClick={() =>
                            removeProjectMemberMutation.mutate(
                              member.membership_id,
                            )
                          }
                          type="button"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Section>
          )}

          <Section
            title="Environments"
            description="Switch between isolated development, staging, and production configuration."
          >
            <label className="form-field">
              <span>Active environment</span>
              <select
                aria-label="Active environment"
                onChange={(event) =>
                  setSelectedEnvironment(
                    event.target.value as ProjectEnvironmentName,
                  )
                }
                value={selectedEnvironment}
              >
                {ENVIRONMENT_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name[0].toUpperCase() + name.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            {environmentsQuery.isPending ? (
              <LoadingState label="Loading project environments" />
            ) : environmentsQuery.isError ? (
              <ErrorState
                error={environmentsQuery.error}
                onRetry={() => void environmentsQuery.refetch()}
              />
            ) : environment ? (
              <>
                <form className={styles.form} onSubmit={updateEnvironment}>
                  <label className="form-field">
                    <span>Non-secret configuration (JSON object)</span>
                    <textarea
                      aria-label="Environment configuration"
                      disabled={!canManageEnvironment}
                      onChange={(event) =>
                        setEnvironmentConfig(event.target.value)
                      }
                      rows={8}
                      spellCheck={false}
                      value={environmentConfig}
                    />
                    <small>
                      Store credentials below as encrypted environment
                      variables, not in this JSON.
                    </small>
                  </label>
                  <fieldset className="form-field">
                    <legend>Resource allocation limits</legend>
                    <p>
                      Limits are stored as environment policy; an execution
                      service must consume them for enforcement. Blank means not
                      configured.
                    </p>
                    <label>
                      CPU (millicores)
                      <input
                        aria-label="CPU allocation in millicores"
                        disabled={!canManageEnvironment}
                        inputMode="numeric"
                        onChange={(event) => setCpuMillis(event.target.value)}
                        value={cpuMillis}
                      />
                    </label>
                    <label>
                      Memory (MiB)
                      <input
                        aria-label="Memory allocation in MiB"
                        disabled={!canManageEnvironment}
                        inputMode="numeric"
                        onChange={(event) => setMemoryMb(event.target.value)}
                        value={memoryMb}
                      />
                    </label>
                    <label>
                      Storage (MiB)
                      <input
                        aria-label="Storage allocation in MiB"
                        disabled={!canManageEnvironment}
                        inputMode="numeric"
                        onChange={(event) => setStorageMb(event.target.value)}
                        value={storageMb}
                      />
                    </label>
                    <label>
                      Maximum concurrent runs
                      <input
                        aria-label="Maximum concurrent runs"
                        disabled={!canManageEnvironment}
                        inputMode="numeric"
                        onChange={(event) =>
                          setMaxConcurrentRuns(event.target.value)
                        }
                        value={maxConcurrentRuns}
                      />
                    </label>
                  </fieldset>
                  <button
                    className="button button-primary"
                    disabled={
                      !canManageEnvironment ||
                      updateEnvironmentMutation.isPending
                    }
                    type="submit"
                  >
                    {updateEnvironmentMutation.isPending
                      ? "Saving…"
                      : "Save environment"}
                  </button>
                </form>

                <div className={styles.subsection}>
                  <h3>Environment variables</h3>
                  <p>
                    Values are encrypted at rest and write-only. Existing values
                    are never returned.
                  </p>
                  {variablesQuery.isError ? (
                    <ErrorState
                      error={variablesQuery.error}
                      onRetry={() => void variablesQuery.refetch()}
                    />
                  ) : (
                    <ul className={styles.list}>
                      {(variablesQuery.data ?? []).map((variable) => (
                        <li key={variable.name}>
                          <span>
                            <strong>{variable.name}</strong> · configured
                          </span>
                          <button
                            className="button button-secondary"
                            disabled={
                              !canManageEnvironment ||
                              deleteVariableMutation.isPending
                            }
                            onClick={() =>
                              deleteVariableMutation.mutate(variable.name)
                            }
                            type="button"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form className={styles.form} onSubmit={setVariable}>
                    <label className="form-field">
                      <span>Variable name</span>
                      <input
                        autoCapitalize="characters"
                        autoComplete="off"
                        disabled={!canManageEnvironment}
                        maxLength={128}
                        onChange={(event) =>
                          setVariableName(event.target.value.toUpperCase())
                        }
                        pattern="[A-Z_][A-Z0-9_]*"
                        required
                        value={variableName}
                      />
                    </label>
                    <label className="form-field">
                      <span>Variable value</span>
                      <input
                        autoComplete="new-password"
                        disabled={!canManageEnvironment}
                        onChange={(event) =>
                          setVariableValue(event.target.value)
                        }
                        required
                        type="password"
                        value={variableValue}
                      />
                    </label>
                    <button
                      className="button button-primary"
                      disabled={
                        !canManageEnvironment ||
                        !variableName ||
                        !variableValue ||
                        setVariableMutation.isPending
                      }
                      type="submit"
                    >
                      {setVariableMutation.isPending
                        ? "Encrypting…"
                        : "Save variable"}
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <EmptyState
                title="Environment unavailable"
                description="This project does not have the selected environment."
              />
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
