export function workspaceOverviewPath(slug: string) {
  return `/w/${encodeURIComponent(slug)}/overview`;
}

export function workspaceOnboardingPath(slug: string) {
  return `/onboarding/${encodeURIComponent(slug)}`;
}

export function workspaceSourceSetupPath(
  slug: string,
  sourceId?: string | null,
) {
  return `${workspaceOnboardingPath(slug)}/sources${sourceId ? `?source_id=${encodeURIComponent(sourceId)}` : ""}`;
}

export function workspaceLaunchPath(slug: string) {
  return `/workspaces/open/${encodeURIComponent(slug)}`;
}

export function workspaceAISetupPath(slug: string) {
  return `${workspaceOnboardingPath(slug)}/ai`;
}
