import type { Metadata } from "next";
import { LegalPage, PrivacyPolicyPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: {
    absolute:
      process.env.NODE_ENV === "production"
        ? "Privacy Policy | Core"
        : "Privacy Policy draft | Core",
  },
  description:
    process.env.NODE_ENV === "production"
      ? "Publication status of the Core Privacy Policy."
      : "Unpublished Core Privacy Policy draft for owner and counsel review.",
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return process.env.NODE_ENV === "production" ? (
    <LegalPage kind="privacy" />
  ) : (
    <PrivacyPolicyPage />
  );
}
