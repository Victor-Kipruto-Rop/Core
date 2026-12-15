import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OIDC_COOKIE_NAMES } from "./oidc";
import { readAuthSession } from "./session-store";
import { getServerEnvironment } from "./server-environment";

export async function requireDashboardSession(returnTo: string): Promise<void> {
  if (getServerEnvironment() === "development") return;

  const cookieStore = await cookies();
  const sessionId = cookieStore.get(OIDC_COOKIE_NAMES.session)?.value;
  const session = sessionId ? await readAuthSession(sessionId) : null;
  if (!session) {
    redirect(
      `/auth/error?reason=expired_session&returnTo=${encodeURIComponent(returnTo)}`,
    );
  }
}
