import { redirect } from "next/navigation";

/** The standalone onboarding area handles both first and additional workspaces. */
export default function CreateWorkspacePage() {
  redirect("/onboarding");
}
