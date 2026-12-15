import type { Metadata } from "next";
import brand from "../../../../packages/shared/src/platform_shared/brand.json";

export const BRAND = brand;

function configuredHttpUrl(
  value: string | undefined,
  name: string,
): string | undefined {
  if (!value) return undefined;

  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must use http or https.`);
  }
  return parsed.toString();
}

export const SITE_URL = configuredHttpUrl(
  process.env.NEXT_PUBLIC_SITE_URL,
  "NEXT_PUBLIC_SITE_URL",
);
export const DASHBOARD_URL =
  configuredHttpUrl(
    process.env.NEXT_PUBLIC_DASHBOARD_URL,
    "NEXT_PUBLIC_DASHBOARD_URL",
  ) ?? "http://localhost:3001";
export const API_DOCS_URL = configuredHttpUrl(
  process.env.NEXT_PUBLIC_API_DOCS_URL,
  "NEXT_PUBLIC_API_DOCS_URL",
);
export const SOURCE_CODE_URL = configuredHttpUrl(
  process.env.NEXT_PUBLIC_SOURCE_CODE_URL,
  "NEXT_PUBLIC_SOURCE_CODE_URL",
);

export function pageMetadata(
  title: string,
  description: string,
  path: string,
): Metadata {
  return {
    title,
    description,
    alternates: SITE_URL ? { canonical: path } : undefined,
    openGraph: {
      type: "website",
      title: `${title} | ${BRAND.name}`,
      description,
      url: SITE_URL ? new URL(path, SITE_URL).toString() : undefined,
      siteName: BRAND.name,
    },
  };
}

export function dashboardHref(path: string): string {
  return new URL(path, DASHBOARD_URL).toString();
}
