import type { Metadata } from "next";
import { ProjectsPage } from "@/features/workspaces/projects-page";

export const metadata: Metadata = { title: "Projects and environments" };

export default async function Projects({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <ProjectsPage workspaceSlug={workspaceSlug} />;
}
