import type { Metadata } from "next";
import { NotificationAlertRulesPage } from "@/features/notifications/notification-alert-rules-page";

export const metadata: Metadata = { title: "Alert rules" };

export default async function Page({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <NotificationAlertRulesPage workspaceSlug={workspaceSlug} />;
}
