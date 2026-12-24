import type { Metadata } from "next";
import { NotificationCenterPage } from "@/features/notifications/notification-center-page";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return (
    <NotificationCenterPage key={workspaceSlug} workspaceSlug={workspaceSlug} />
  );
}
