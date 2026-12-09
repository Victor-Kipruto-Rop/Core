import type { Metadata } from "next";
import {
  AuthExperience,
  type AuthErrorCode,
} from "@/components/auth/auth-experience";
import { safeInternalReturnPath } from "@/lib/auth/oidc";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const errorCodes = new Set<string>([
  "configuration_error",
  "expired_session",
  "invalid_transaction",
  "restart_cookie",
  "service_unavailable",
  "email_verification_required",
  "account_disabled",
  "account_conflict",
  "temporarily_restricted",
  "provider_cancelled",
  "provider_unavailable",
]);

function firstValue(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function isAuthErrorCode(value: string | undefined): value is AuthErrorCode {
  return value !== undefined && errorCodes.has(value);
}

export default async function AuthenticationErrorPage({
  searchParams,
}: {
  searchParams: Promise<{
    reason?: string | string[];
    returnTo?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const reason = firstValue(params.reason);
  const returnTo = safeInternalReturnPath(firstValue(params.returnTo));

  return (
    <AuthExperience
      error={isAuthErrorCode(reason) ? reason : "invalid_transaction"}
      returnTo={returnTo}
    />
  );
}
