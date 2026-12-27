"use client";

import { useCallback, useEffect, useState } from "react";
import { notify } from "@/lib/notifications";
import type { ProjectEnvironmentName } from "@/lib/api/client";

const PROJECT_CONTEXT_EVENT = "core:project-context-change";
function isEnvironmentName(
  value: string | null,
): value is ProjectEnvironmentName {
  return (
    value === "development" || value === "staging" || value === "production"
  );
}

type ProjectContextDetail = {
  workspaceId: string;
  projectId: string;
  environment: ProjectEnvironmentName;
};

function projectKey(workspaceId: string) {
  return `core.active-project.${workspaceId}`;
}

function environmentKey(workspaceId: string) {
  return `core.active-environment.${workspaceId}`;
}

function readContext(workspaceId: string): ProjectContextDetail {
  const savedEnvironment = window.localStorage.getItem(
    environmentKey(workspaceId),
  );
  return {
    workspaceId,
    projectId: window.localStorage.getItem(projectKey(workspaceId)) ?? "",
    environment: isEnvironmentName(savedEnvironment)
      ? savedEnvironment
      : "development",
  };
}

export function useActiveProjectContext(workspaceId: string) {
  const [projectId, setProjectId] = useState("");
  const [environment, setEnvironment] =
    useState<ProjectEnvironmentName>("development");

  const applyContext = useCallback((context: ProjectContextDetail) => {
    setProjectId(context.projectId);
    setEnvironment(context.environment);
  }, []);

  useEffect(() => {
    const sync = (event?: Event) => {
      if (event instanceof CustomEvent) {
        const detail = event.detail as ProjectContextDetail | undefined;
        if (detail?.workspaceId !== workspaceId) return;
        applyContext(detail);
        return;
      }
      try {
        applyContext(readContext(workspaceId));
      } catch {
        notify.info("Project selection could not be restored.");
      }
    };

    sync();
    window.addEventListener(PROJECT_CONTEXT_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(PROJECT_CONTEXT_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [applyContext, workspaceId]);

  const updateContext = useCallback(
    (nextProjectId: string, nextEnvironment: ProjectEnvironmentName) => {
      const context = {
        workspaceId,
        projectId: nextProjectId,
        environment: nextEnvironment,
      };
      setProjectId(nextProjectId);
      setEnvironment(nextEnvironment);
      try {
        window.localStorage.setItem(projectKey(workspaceId), nextProjectId);
        window.localStorage.setItem(
          environmentKey(workspaceId),
          nextEnvironment,
        );
      } catch {
        notify.info("Project selection could not be saved.");
      }
      window.dispatchEvent(
        new CustomEvent(PROJECT_CONTEXT_EVENT, { detail: context }),
      );
    },
    [workspaceId],
  );
  const updateProjectId = useCallback(
    (nextProjectId: string) => updateContext(nextProjectId, environment),
    [environment, updateContext],
  );
  const updateEnvironment = useCallback(
    (nextEnvironment: ProjectEnvironmentName) =>
      updateContext(projectId, nextEnvironment),
    [projectId, updateContext],
  );

  return {
    projectId,
    environment,
    setProjectContext: updateContext,
    setProjectId: updateProjectId,
    setEnvironment: updateEnvironment,
  };
}
