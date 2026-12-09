import { NextRequest } from "next/server";
import { createOidcAuthorizationRedirect } from "@/lib/auth/oidc";

export function GET(request: NextRequest) {
  return createOidcAuthorizationRedirect(request, "registrations");
}
