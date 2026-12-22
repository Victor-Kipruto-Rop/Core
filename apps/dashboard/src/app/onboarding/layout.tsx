import type { ReactNode } from "react";
import { requireDashboardSession } from "@/lib/auth/server-route-guard";

export default async function OnboardingLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireDashboardSession("/onboarding");
  return children;
}
