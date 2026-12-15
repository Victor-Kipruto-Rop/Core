import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  if (!SITE_URL) {
    return {
      rules: { userAgent: "*", disallow: "/" },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/403", "/500", "/503", "/maintenance"],
    },
    sitemap: new URL("/sitemap.xml", SITE_URL).toString(),
  };
}
