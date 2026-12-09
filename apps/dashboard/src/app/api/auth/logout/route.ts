import { NextRequest, NextResponse } from "next/server";
import { LEGACY_OIDC_COOKIE_NAMES, OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  AUTH_NOTIFICATION_FLASH_PATH,
} from "@/lib/notifications/auth-flash";

export function POST(request: NextRequest) {
  const issuer = process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER?.replace(/\/+$/, "");
  const logoutUrl = issuer
    ? new URL(`${issuer}/protocol/openid-connect/logout`)
    : new URL("/", request.url);
  if (issuer) {
    logoutUrl.searchParams.set("client_id", "data-platform-dashboard");
    logoutUrl.searchParams.set(
      "post_logout_redirect_uri",
      new URL("/", request.url).origin,
    );
  }
  const response = NextResponse.redirect(logoutUrl);
  for (const name of [
    ...Object.values(OIDC_COOKIE_NAMES),
    ...Object.values(LEGACY_OIDC_COOKIE_NAMES),
  ]) {
    response.cookies.delete(name);
  }
  for (const cookie of request.cookies.getAll()) {
    if (!cookie.name.startsWith(AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX)) {
      continue;
    }
    response.cookies.set(cookie.name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: AUTH_NOTIFICATION_FLASH_PATH,
    });
  }
  return response;
}
