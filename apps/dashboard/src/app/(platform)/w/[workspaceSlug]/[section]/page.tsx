import { notFound } from "next/navigation";
import { AIPlayground } from "@/features/rag/ai-playground";
import { RAGWorkspacePage } from "@/features/rag/rag-workspace-page";
import { ResourcePage } from "@/features/workspace-resources/resource-page";
import {
  isResourceSection,
  resourceSections,
} from "@/features/workspace-resources/sections";

type Props = {
  params: Promise<{ workspaceSlug: string; section: string }>;
  searchParams: Promise<{ mode?: string | string[] }>;
};

const assistantTitles: Record<string, string> = {
  "ai-playground": "AI playground",
  conversations: "Conversations",
  "ai-evaluations": "AI evaluations",
};

export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return {
    title: isResourceSection(section)
      ? resourceSections[section].title
      : Object.hasOwn(assistantTitles, section)
        ? assistantTitles[section]
        : undefined,
  };
}

export default async function WorkspaceSection({
  params,
  searchParams,
}: Props) {
  const { workspaceSlug, section } = await params;
  if (section === "ai-playground" && (await searchParams).mode !== "answer") {
    return <AIPlayground key={workspaceSlug} workspaceSlug={workspaceSlug} />;
  }
  if (Object.hasOwn(assistantTitles, section)) {
    return (
      <RAGWorkspacePage
        key={`${workspaceSlug}:${section}`}
        workspaceSlug={workspaceSlug}
        heading={
          section === "ai-playground"
            ? "Generate a grounded answer"
            : assistantTitles[section]
        }
        retrievalHref={
          section === "ai-playground"
            ? `/w/${encodeURIComponent(workspaceSlug)}/ai-playground`
            : undefined
        }
        initialTool={section === "ai-evaluations" ? "evaluations" : "ask"}
      />
    );
  }
  if (!isResourceSection(section)) notFound();
  return (
    <ResourcePage
      key={`${workspaceSlug}:${section}`}
      workspaceSlug={workspaceSlug}
      section={section}
    />
  );
}
