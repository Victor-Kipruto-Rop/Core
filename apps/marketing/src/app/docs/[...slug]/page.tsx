import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  DocsArticlePage,
  generateDocArticleMetadata,
} from "@/components/docs/docs-article";
import { getPublishedDocs } from "@/lib/docs-content";

const STATIC_DOC_ROUTES = new Set(["getting-started", "concepts"]);

export function generateStaticParams() {
  return getPublishedDocs()
    .filter((article) => !STATIC_DOC_ROUTES.has(article.slug))
    .map((article) => ({ slug: article.slug.split("/") }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return generateDocArticleMetadata(slug.join("/"));
}

export default async function DocumentationArticleRoute({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const articleSlug = slug.join("/");
  if (!getPublishedDocs().some((article) => article.slug === articleSlug)) {
    notFound();
  }
  return <DocsArticlePage slug={articleSlug} />;
}
