import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: { absolute: "Terms of Service | Core" },
  description: "Publication status of the Core Terms of Service.",
  robots: { index: false, follow: false },
};

export default function TermsPage() {
  return <LegalPage kind="terms" />;
}
