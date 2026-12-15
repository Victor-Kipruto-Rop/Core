import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";

const contentRoot = path.join(process.cwd(), "src", "content", "docs");
const allowedAvailability = new Set([
  "available",
  "beta",
  "planned",
  "deprecated",
]);
const articles = [];

async function collectMarkdown(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectMarkdown(filePath);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      const source = await readFile(filePath, "utf8");
      const { data, content } = matter(source);
      articles.push({ filePath, data, content });
    }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function slugifyHeading(value) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

await collectMarkdown(contentRoot);
assert(articles.length > 0, "No documentation Markdown articles were found.");

const slugs = new Set();
const articleBySlug = new Map();
for (const article of articles) {
  const { data, content, filePath } = article;
  for (const field of [
    "slug",
    "title",
    "description",
    "category",
    "version",
    "availability",
    "updated",
  ]) {
    assert(
      typeof data[field] === "string" && data[field].trim(),
      `Missing frontmatter "${field}" in ${filePath}`,
    );
  }
  assert(
    /^[a-z0-9]+(?:[/-][a-z0-9]+)*$/.test(data.slug),
    `Invalid documentation slug "${data.slug}" in ${filePath}`,
  );
  assert(
    Number.isInteger(data.order),
    `Documentation order must be an integer in ${filePath}`,
  );
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(data.updated) &&
      !Number.isNaN(Date.parse(`${data.updated}T00:00:00.000Z`)),
    `Documentation updated date must use YYYY-MM-DD in ${filePath}`,
  );
  assert(
    allowedAvailability.has(data.availability),
    `Invalid availability "${data.availability}" in ${filePath}`,
  );
  assert(
    data.availability === "planned" || content.trim().length >= 120,
    `Published article is too short in ${filePath}`,
  );
  assert(!slugs.has(data.slug), `Duplicate documentation slug "${data.slug}".`);
  assert(
    !/(?:AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{24,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/.test(
      content,
    ),
    `Possible credential found in ${filePath}`,
  );
  slugs.add(data.slug);
  articleBySlug.set(data.slug, article);
}

const staticDocs = new Set(["api", "concepts", "getting-started"]);
for (const article of articles) {
  const headings = new Set(
    [...article.content.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) =>
      slugifyHeading(match[1]),
    ),
  );
  for (const [, target] of article.content.matchAll(/\[[^\]]+\]\((\/[^)\s]*)\)/g)) {
    if (!target.startsWith("/docs/")) continue;
    const [targetPath, targetAnchor] = target.slice(1).split("#");
    const slug = targetPath.slice("docs/".length);
    if (slug === "") continue;
    assert(
      staticDocs.has(slug) || articleBySlug.has(slug),
      `Broken documentation link "${target}" in ${article.filePath}`,
    );
    if (targetAnchor) {
      const linkedArticle = articleBySlug.get(slug);
      if (linkedArticle) {
        const linkedHeadings = new Set(
          [...linkedArticle.content.matchAll(/^#{1,6}\s+(.+)$/gm)].map(
            (match) => slugifyHeading(match[1]),
          ),
        );
        assert(
          linkedHeadings.has(targetAnchor),
          `Broken heading link "${target}" in ${article.filePath}`,
        );
      }
    }
  }
}

console.log(`Validated ${articles.length} documentation articles and internal links.`);
