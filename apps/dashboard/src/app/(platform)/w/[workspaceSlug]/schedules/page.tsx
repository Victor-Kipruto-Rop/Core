import type { Metadata } from "next";
import { SchedulesPage } from "@/features/schedules/schedules-page";

export const metadata: Metadata = { title: "Schedules" };

export default async function WorkspaceSchedulesRoute({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  return <SchedulesPage workspaceSlug={workspaceSlug} />;
}
