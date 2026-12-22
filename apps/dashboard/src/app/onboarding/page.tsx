import { WorkspaceCreateForm } from "@/features/workspaces/workspace-create-form";

export default function WorkspaceOnboardingEntry() {
  return (
    <main className="onboarding-create" id="main-content">
      <section
        aria-labelledby="workspace-create-title"
        className="workspace-picker-card"
      >
        <p className="eyebrow">Workspace setup</p>
        <h1 id="workspace-create-title">Create a workspace</h1>
        <p className="entry-description">
          Set up a workspace for your data sources, pipelines, and team.
        </p>
        <WorkspaceCreateForm />
      </section>
    </main>
  );
}
