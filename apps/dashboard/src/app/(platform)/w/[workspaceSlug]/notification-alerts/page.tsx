import type { Metadata } from "next";
import { NotificationAlertsPage } from "@/features/notifications/notification-alerts-page";

export const metadata: Metadata = { title: "Notification alerts" };

export default async function Page({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <NotificationAlertsPage workspaceSlug={workspaceSlug} />;
}
