import type { Metadata } from "next";
import { OnboardingEntryPage } from "@/features/onboarding/onboarding-entry-page";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Get started",
  robots: { index: false, follow: false },
};

export default async function OnboardingPage() {
  await requireDashboardSession("/onboarding");

  return <OnboardingEntryPage />;
}
