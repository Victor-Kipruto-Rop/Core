import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export type DocsArticle = {
  slug: string;
  title: string;
  description: string;
  category: string;
  order: number;
  version: string;
  availability: "available" | "beta" | "planned" | "deprecated";
  updated: string;
  keywords: string[];
  content: string;
};

export type DocsSearchEntry = Pick<
  DocsArticle,
  "slug" | "title" | "description" | "category" | "version" | "keywords"
> & {
  headings: string[];
  content: string;
};

const DOCS_CONTENT_ROOT = path.join(process.cwd(), "src", "content", "docs");
const VALID_SLUG = /^[a-z0-9]+(?:[/-][a-z0-9]+)*$/;
const AVAILABILITY_VALUES = [
  "available",
  "beta",
  "planned",
  "deprecated",
] as const;

function isAvailability(value: string): value is DocsArticle["availability"] {
  return AVAILABILITY_VALUES.some((candidate) => candidate === value);
}

function findMarkdownFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findMarkdownFiles(entryPath);
    return entry.isFile() && entry.name.endsWith(".md") ? [entryPath] : [];
  });
}

function requiredString(
  value: unknown,
  field: string,
  filePath: string,
): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Documentation frontmatter "${field}" is required in ${filePath}.`);
  }
  return value.trim();
}

function parseArticle(filePath: string): DocsArticle {
  const parsed = matter(readFileSync(filePath, "utf8"));
  const { data } = parsed;
  const slug = requiredString(data.slug, "slug", filePath);
  if (!VALID_SLUG.test(slug)) {
    throw new Error(`Invalid documentation slug "${slug}" in ${filePath}.`);
  }

  const availability = requiredString(data.availability, "availability", filePath);
  if (!isAvailability(availability)) {
    throw new Error(`Invalid documentation availability in ${filePath}.`);
  }

  if (typeof data.order !== "number" || !Number.isInteger(data.order)) {
    throw new Error(`Documentation order must be an integer in ${filePath}.`);
  }

  const keywords = Array.isArray(data.keywords)
    ? data.keywords.filter(
        (keyword: unknown): keyword is string => typeof keyword === "string",
      )
    : [];
  const updated = requiredString(data.updated, "updated", filePath);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(updated) ||
    Number.isNaN(Date.parse(`${updated}T00:00:00.000Z`))
  ) {
    throw new Error(`Documentation updated date must use YYYY-MM-DD in ${filePath}.`);
  }
  const content = parsed.content.trim();
  if (availability !== "planned" && content.length < 120) {
    throw new Error(`Published documentation content is too short in ${filePath}.`);
  }

  return {
    slug,
    title: requiredString(data.title, "title", filePath),
    description: requiredString(data.description, "description", filePath),
    category: requiredString(data.category, "category", filePath),
    order: data.order,
    version: requiredString(data.version, "version", filePath),
    availability,
    updated,
    keywords,
    content,
  };
}

export function getPublishedDocs(): DocsArticle[] {
  const articles = findMarkdownFiles(DOCS_CONTENT_ROOT)
    .map(parseArticle)
    .filter((article) => article.availability !== "planned");
  const seenSlugs = new Set<string>();

  for (const article of articles) {
    if (seenSlugs.has(article.slug)) {
      throw new Error(`Duplicate documentation slug "${article.slug}".`);
    }
    seenSlugs.add(article.slug);
  }

  return articles.sort(
    (left, right) =>
      left.category.localeCompare(right.category) ||
      left.order - right.order ||
      left.title.localeCompare(right.title),
  );
}

export function getDocsArticle(slug: string): DocsArticle | undefined {
  return getPublishedDocs().find((article) => article.slug === slug);
}

export function getDocsSearchIndex(): DocsSearchEntry[] {
  return getPublishedDocs().map((article) => {
    const headings = [...article.content.matchAll(/^#{1,3}\s+(.+)$/gm)].map(
      (match) => match[1].trim(),
    );
    const searchableContent = article.content
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[#>*_~-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    return {
      slug: article.slug,
      title: article.title,
      description: article.description,
      category: article.category,
      version: article.version,
      keywords: article.keywords,
      headings,
      content: searchableContent,
    };
  });
}
