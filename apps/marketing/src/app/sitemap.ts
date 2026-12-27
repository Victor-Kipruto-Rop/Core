import type { MetadataRoute } from "next";
import { getPublishedDocs } from "@/lib/docs-content";
import { SITE_URL } from "@/lib/site";

const staticPublicPaths = [
  "/",
  "/product",
  "/features",
  "/integrations",
  "/solutions",
  "/pricing",
  "/changelog",
  "/docs",
  "/docs/api",
  "/about",
  "/contact",
  "/security",
  "/status",
];

export default function sitemap(): MetadataRoute.Sitemap {
  if (!SITE_URL) return [];

  const publicPaths = [
    ...staticPublicPaths,
    ...getPublishedDocs().map((article) => `/docs/${article.slug}`),
  ];

  return publicPaths.map((path) => ({
    url: new URL(path, SITE_URL).toString(),
    changeFrequency: "monthly",
    priority: path === "/" ? 1 : 0.7,
  }));
}
