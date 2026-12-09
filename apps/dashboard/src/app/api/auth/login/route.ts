import { NextRequest } from "next/server";
import { createOidcAuthorizationRedirect } from "@/lib/auth/oidc";

export async function GET(request: NextRequest) {
  return createOidcAuthorizationRedirect(request, "auth");
}
