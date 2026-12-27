import { DocsChrome } from "@/components/docs/docs-chrome";
import { getDocsSearchIndex, getPublishedDocs } from "@/lib/docs-content";
import "./docs.css";

export default function DocumentationLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const articles = getPublishedDocs();
  return (
    <DocsChrome articles={articles} searchIndex={getDocsSearchIndex()}>
      {children}
    </DocsChrome>
  );
}
