import type { Metadata } from "next";
import { NotificationEscalationPage } from "@/features/notifications/notification-escalation-page";

export const metadata: Metadata = { title: "Escalation policies" };

export default async function Page({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <NotificationEscalationPage workspaceSlug={workspaceSlug} />;
}
