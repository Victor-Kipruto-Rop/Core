import type { Metadata } from "next";
import { LegalOverview } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: { absolute: "Legal information | Core" },
  description: "Publication status of Core legal documents.",
  robots: { index: false, follow: false },
};

export default function LegalOverviewPage() {
  return <LegalOverview />;
}
