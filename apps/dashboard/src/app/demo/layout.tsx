import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DemoProvider } from "@/features/demo/store";
import { BRAND } from "@/lib/branding/brand-config";

export const metadata: Metadata = {
  title: "Interactive demo",
  description: BRAND.description,
  robots: { index: true, follow: true },
};

export default function DemoLayout({ children }: { children: ReactNode }) {
  return <DemoProvider>{children}</DemoProvider>;
}
