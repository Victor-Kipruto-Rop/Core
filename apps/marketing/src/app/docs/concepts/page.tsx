import { DocsArticlePage } from "@/components/docs/docs-article";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Core concepts",
  "Learn how workspaces, connectors, pipelines, runs, datasets and knowledge bases fit together.",
  "/docs/concepts",
);

export default function ConceptsPage() {
  return <DocsArticlePage slug="concepts" />;
}
