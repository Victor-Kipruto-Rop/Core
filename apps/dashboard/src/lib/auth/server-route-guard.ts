import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { OIDC_COOKIE_NAMES } from "./oidc";
import { getServerEnvironment } from "./server-environment";
import { readAuthSession } from "./session-store";

export async function requireDashboardSession(returnTo: string): Promise<void> {
  const target = encodeURIComponent(returnTo);
  try {
    if (getServerEnvironment() === "development") return;
  } catch {
    redirect(`/auth/error?reason=configuration_error&returnTo=${target}`);
  }
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(OIDC_COOKIE_NAMES.session)?.value;
  let session = null;
  try {
    session = sessionId ? await readAuthSession(sessionId) : null;
  } catch {
    redirect(`/auth/error?reason=service_unavailable&returnTo=${target}`);
  }
  if (!session)
    redirect(`/auth/error?reason=expired_session&returnTo=${target}`);
}
