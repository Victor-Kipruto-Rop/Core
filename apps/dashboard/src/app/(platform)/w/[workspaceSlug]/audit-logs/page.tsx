import type { Metadata } from "next";
import { AuditLogsPage } from "@/features/audit-logs/audit-logs-page";

export const metadata: Metadata = { title: "Audit logs" };

export default async function AuditLogs({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <AuditLogsPage key={workspaceSlug} workspaceSlug={workspaceSlug} />;
}
