import { redirect } from "next/navigation";

export default async function WorkspaceOnboardingPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  redirect(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
}
