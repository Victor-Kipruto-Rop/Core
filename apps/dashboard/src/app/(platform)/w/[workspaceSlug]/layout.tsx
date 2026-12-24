import { requireDashboardSession } from "@/lib/auth/server-route-guard";
import type { Metadata } from "next";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function WorkspaceLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ workspaceSlug: string }>;
}>) {
  const { workspaceSlug } = await params;
  await requireDashboardSession(
    `/w/${encodeURIComponent(workspaceSlug)}/overview`,
  );
  return (
    <DashboardShell workspaceSlug={workspaceSlug}>{children}</DashboardShell>
  );
}
