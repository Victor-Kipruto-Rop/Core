import type { Metadata, Viewport } from "next";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SiteToastHost } from "@/components/site-toast";
import { BRAND, SITE_URL } from "@/lib/site";
import "./globals.css";
import "./home.css";
import "./maintenance.css";
import "./product.css";
import "./pricing.css";
import "./status.css";
import "@/components/site-toast.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL ?? "http://localhost:3002"),
  title: {
    default: `${BRAND.name} | ${BRAND.descriptor}`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.description,
  applicationName: BRAND.name,
  ...(SITE_URL ? { alternates: { canonical: "/" } } : {}),
  robots: SITE_URL
    ? { index: true, follow: true }
    : { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: BRAND.name,
    title: `${BRAND.name} | ${BRAND.descriptor}`,
    description: BRAND.marketing_message,
    ...(SITE_URL ? { url: SITE_URL } : {}),
    images: [
      {
        url: BRAND.assets.og_image_light,
        width: 1200,
        height: 630,
        alt: `${BRAND.name}: ${BRAND.descriptor}`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} | ${BRAND.descriptor}`,
    description: BRAND.marketing_message,
    images: [BRAND.assets.og_image_light],
  },
  icons: {
    icon: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
  themeColor: "#f5f6f3",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <SiteHeader />
        {children}
        <SiteFooter />
        <SiteToastHost />
      </body>
    </html>
  );
}
