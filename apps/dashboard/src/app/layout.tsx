import type { Metadata, Viewport } from "next";
import { GlobalToaster } from "@/components/feedback/global-toaster";
import { BRAND } from "@/lib/branding/brand-config";
import { AppProviders } from "@/providers/app-providers";
import "./globals.css";

const publicOrigin = process.env.NEXT_PUBLIC_APP_URL;
const metadataBase = publicOrigin ? new URL(publicOrigin) : undefined;
const title = `${BRAND.name} — ${BRAND.descriptor}`;
const socialImages = metadataBase
  ? [
      {
        url: BRAND.assets.og_image_dark,
        width: 1200,
        height: 630,
        alt: title,
      },
      {
        url: BRAND.assets.og_image_light,
        width: 1200,
        height: 630,
        alt: title,
      },
    ]
  : [];

export const metadata: Metadata = {
  metadataBase,
  title: {
    default: title,
    template: `%s | ${BRAND.name}`,
  },
  applicationName: BRAND.name,
  description: BRAND.description,
  ...(metadataBase ? { alternates: { canonical: "/" } } : {}),
  openGraph: {
    type: "website",
    siteName: BRAND.name,
    title,
    description: BRAND.marketing_message,
    ...(socialImages.length > 0 ? { images: socialImages } : {}),
  },
  twitter: {
    card: "summary_large_image",
    title,
    description: BRAND.marketing_message,
    ...(socialImages.length > 0
      ? { images: socialImages.map((image) => image.url) }
      : {}),
  },
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: BRAND.assets.favicon, type: "image/svg+xml" },
      {
        url: BRAND.assets.favicon_png_16,
        sizes: "16x16",
        type: "image/png",
      },
      {
        url: BRAND.assets.favicon_png_32,
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: BRAND.assets.favicon_png_48,
        sizes: "48x48",
        type: "image/png",
      },
      { url: BRAND.assets.favicon_ico, sizes: "48x48", type: "image/x-icon" },
    ],
    shortcut: BRAND.assets.favicon_ico,
    apple: BRAND.assets.apple_touch_icon,
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#09090B" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <AppProviders>
          {children}
          <GlobalToaster />
        </AppProviders>
      </body>
    </html>
  );
}
