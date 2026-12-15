import { Children, isValidElement, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";
import { DocsBreadcrumbs } from "@/components/docs/docs-chrome";
import { DocsCodeBlock } from "@/components/docs/code-block";
import { DocsFeedbackForm } from "@/components/docs/docs-feedback-form";
import { getDocsArticle, getPublishedDocs } from "@/lib/docs-content";

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

const markdownComponents: Components = {
  a({ href, children, ...props }) {
    if (href?.startsWith("/")) {
      return (
        <Link href={href} {...props}>
          {children}
        </Link>
      );
    }
    return (
      <a href={href} rel="noreferrer" target="_blank" {...props}>
        {children}
      </a>
    );
  },
  pre({ children }) {
    const child = Children.toArray(children)[0];
    if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      return <pre>{children}</pre>;
    }
    const languageClass = child.props.className ?? "";
    const language = languageClass.replace(/^language-/, "") || "text";
    return (
      <DocsCodeBlock
        code={extractText(child.props.children)}
        language={language}
      >
        {child}
      </DocsCodeBlock>
    );
  },
};

export function generateDocArticleMetadata(slug: string) {
  const article = getDocsArticle(slug);
  if (!article) return {};
  return {
    title: article.title,
    description: article.description,
    alternates: { canonical: `/docs/${article.slug}` },
    openGraph: {
      type: "article" as const,
      title: article.title,
      description: article.description,
      siteName: "Core",
      modifiedTime: `${article.updated}T00:00:00.000Z`,
    },
  };
}

export function DocsArticlePage({ slug }: { slug: string }) {
  const article = getDocsArticle(slug);
  if (!article) notFound();

  const published = getPublishedDocs();
  const articleIndex = published.findIndex(
    (item) => item.slug === article.slug,
  );
  const previous = published[articleIndex - 1];
  const next = published[articleIndex + 1];

  return (
    <main className="docs-page" id="main-content">
      <article className="docs-article">
        <DocsBreadcrumbs category={article.category} title={article.title} />
        <header className="docs-article-header">
          <div className="docs-article-meta">
            <span className={`docs-availability is-${article.availability}`}>
              {article.availability === "available"
                ? "Available"
                : article.availability}
            </span>
            <span>Core v{article.version}</span>
          </div>
          <h1>{article.title}</h1>
          <p>{article.description}</p>
          <span className="docs-updated">Updated {article.updated}</span>
        </header>
        <div className="docs-markdown">
          <ReactMarkdown
            components={markdownComponents}
            rehypePlugins={[
              rehypeSlug,
              [rehypeHighlight, { ignoreMissing: true }],
            ]}
            remarkPlugins={[remarkGfm]}
          >
            {article.content}
          </ReactMarkdown>
        </div>
        <DocsFeedbackForm
          pageSlug={article.slug}
          pageVersion={article.version}
        />
        <nav aria-label="Article navigation" className="docs-previous-next">
          {previous ? (
            <Link href={`/docs/${previous.slug}`}>
              <span>Previous</span>
              <strong>{previous.title}</strong>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`/docs/${next.slug}`}>
              <span>Next</span>
              <strong>{next.title}</strong>
            </Link>
          )}
        </nav>
      </article>
    </main>
  );
}
