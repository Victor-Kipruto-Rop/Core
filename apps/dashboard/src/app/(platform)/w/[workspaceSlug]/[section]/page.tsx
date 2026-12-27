import { notFound } from "next/navigation";
import { AIEvaluations } from "@/features/rag/ai-evaluations";
import { AIPlayground } from "@/features/rag/ai-playground";
import { ConversationsPage } from "@/features/rag/conversations-page";
import { RAGWorkspacePage } from "@/features/rag/rag-workspace-page";
import { CredentialsPage } from "@/features/workspaces/credentials-page";
import { ApiKeysPage } from "@/features/workspaces/api-keys-page";
import { EmbeddingUsagePage } from "@/features/workspaces/embedding-usage-page";
import { ServiceAccountsPage } from "@/features/workspaces/service-accounts-page";
import { RolesPage } from "@/features/workspaces/roles-page";
import { MembersPage } from "@/features/workspaces/members-page";
import { ResourcePage } from "@/features/workspace-resources/resource-page";
import {
  isResourceSection,
  resourceSections,
} from "@/features/workspace-resources/sections";

type Props = {
  params: Promise<{ workspaceSlug: string; section: string }>;
  searchParams: Promise<{
    mode?: string | string[];
    conversation?: string | string[];
  }>;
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
  if (section === "members")
    return <MembersPage key={workspaceSlug} workspaceSlug={workspaceSlug} />;
  if (section === "roles")
    return <RolesPage key={workspaceSlug} workspaceSlug={workspaceSlug} />;
  if (section === "api-keys")
    return <ApiKeysPage key={workspaceSlug} workspaceSlug={workspaceSlug} />;
  if (section === "credentials")
    return (
      <CredentialsPage key={workspaceSlug} workspaceSlug={workspaceSlug} />
    );
  if (section === "service-accounts")
    return (
      <ServiceAccountsPage key={workspaceSlug} workspaceSlug={workspaceSlug} />
    );
  if (section === "usage")
    return (
      <EmbeddingUsagePage key={workspaceSlug} workspaceSlug={workspaceSlug} />
    );
  const options = await searchParams;
  if (section === "ai-evaluations")
    return <AIEvaluations workspaceSlug={workspaceSlug} />;
  if (section === "conversations")
    return <ConversationsPage workspaceSlug={workspaceSlug} />;
  if (section === "ai-playground" && options.mode !== "answer") {
    return <AIPlayground key={workspaceSlug} workspaceSlug={workspaceSlug} />;
  }
  if (Object.hasOwn(assistantTitles, section)) {
    return (
      <RAGWorkspacePage
        key={`${workspaceSlug}:${section}:${typeof options.conversation === "string" ? options.conversation : ""}`}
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
        initialConversationId={
          section === "ai-playground" &&
          typeof options.conversation === "string"
            ? options.conversation
            : undefined
        }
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
