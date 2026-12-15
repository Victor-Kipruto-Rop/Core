import { DocsArticlePage } from "@/components/docs/docs-article";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Getting started with Core",
  "A practical orientation to the current Core workspace, connector, pipeline and dataset workflows.",
  "/docs/getting-started",
);

export default function GettingStartedPage() {
  return <DocsArticlePage slug="getting-started" />;
}
