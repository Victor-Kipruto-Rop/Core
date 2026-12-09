"use client";

import {
  AlertCircle,
  ArrowRight,
  Clock3,
  CloudOff,
  LoaderCircle,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import {
  BrandDescriptor,
  BrandMotto,
  BrandWordmark,
} from "@/components/branding/brand-logo";
import { BRAND } from "@/lib/branding/brand-config";
import { DataNetwork } from "./data-network";
import { ThemeSelector } from "./theme-selector";

export type AuthErrorCode =
  | "configuration_error"
  | "expired_session"
  | "invalid_transaction"
  | "restart_cookie"
  | "service_unavailable";

type AuthErrorPresentation = {
  icon?: LucideIcon;
  heading: string;
  description: string;
  action: string;
  guidance?: string;
};

const authErrors: Record<AuthErrorCode, AuthErrorPresentation> = {
  configuration_error: {
    icon: ShieldAlert,
    heading: "Sign-in couldn't be started",
    description:
      "Core could not start a sign-in. Please contact your workspace administrator.",
    action: "Try again",
  },
  expired_session: {
    icon: Clock3,
    heading: "Your sign-in session has expired",
    description:
      "Your authentication session is no longer active. Please sign in again to securely access your Core workspace.",
    action: "Back to sign in",
  },
  invalid_transaction: {
    icon: AlertCircle,
    heading: "We couldn't complete your sign-in",
    description:
      "Please start a fresh sign-in to securely access your Core workspace.",
    action: "Back to sign in",
    guidance:
      "Your account remains secure. Contact your workspace administrator if the problem continues.",
  },
  restart_cookie: {
    heading: "Restart your sign-in",
    description:
      "We couldn't restore your sign-in session. Please start again to continue securely.",
    action: "Restart sign-in",
    guidance:
      "If this keeps happening, allow cookies for this site in your browser settings. Keep your browser's security protections enabled.",
  },
  service_unavailable: {
    icon: CloudOff,
    heading: "Authentication temporarily unavailable",
    description:
      "We're unable to connect to the authentication service right now. Please try again shortly.",
    action: "Try again",
  },
};

export function AuthExperience({
  error,
  returnTo = "/",
}: {
  error?: AuthErrorCode;
  returnTo?: string;
}) {
  const [restarting, setRestarting] = useState(false);
  const errorPresentation = error ? authErrors[error] : undefined;
  const loginHref = `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <main className="auth-shell" id="main-content">
      <section aria-labelledby="auth-title" className="auth-panel">
        <header className="auth-header">
          <Link
            aria-label={`${BRAND.name} - Home`}
            className="auth-brand"
            href="/"
          >
            <BrandWordmark />
          </Link>
          <ThemeSelector />
        </header>

        <div className="auth-main">
          {errorPresentation ? (
            <section
              aria-labelledby="auth-title"
              className="auth-form auth-error"
            >
              {errorPresentation.icon ? (
                <span aria-hidden="true" className="auth-error-icon">
                  <errorPresentation.icon size={24} strokeWidth={1.7} />
                </span>
              ) : null}
              <h1 id="auth-title">{errorPresentation.heading}</h1>
              <p className="auth-description">
                {errorPresentation.description}
              </p>
              <a
                aria-busy={restarting}
                className="auth-primary-button auth-submit auth-error-action"
                href={loginHref}
                onClick={() => setRestarting(true)}
              >
                {restarting ? (
                  <LoaderCircle
                    aria-hidden="true"
                    className="auth-restart-spinner"
                    size={16}
                  />
                ) : null}
                <span>{errorPresentation.action}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="auth-submit-arrow"
                  size={16}
                />
              </a>
              <span aria-live="polite" className="sr-only">
                {restarting ? "Starting secure sign-in." : ""}
              </span>
              {errorPresentation.guidance ? (
                <p className="auth-error-guidance">
                  {errorPresentation.guidance}
                </p>
              ) : null}
            </section>
          ) : (
            <div className="auth-form">
              <h1 id="auth-title">Welcome back</h1>
              <p className="auth-description">
                Sign in to your Core workspace.
              </p>
              <a
                className="auth-primary-button auth-submit"
                href="/api/auth/login?returnTo=%2F"
              >
                <span>Sign in</span>
                <ArrowRight
                  aria-hidden="true"
                  className="auth-submit-arrow"
                  size={16}
                />
              </a>
              <p className="auth-register">
                New to Core?{" "}
                <a href="/api/auth/register">Create workspace account</a>
              </p>
            </div>
          )}
        </div>

        <footer className="auth-footer">
          <span>© {new Date().getFullYear()} Core</span>
          <nav aria-label="Legal" className="auth-footer-links">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </footer>
      </section>

      <aside aria-label="Core architecture" className="auth-visual">
        <DataNetwork />
        <div className="auth-visual-copy">
          <BrandDescriptor className="auth-visual-eyebrow" />
          <h2>
            <BrandMotto />
          </h2>
          <p>{BRAND.marketing_message}</p>
          <p className="auth-visual-note">
            Illustrative flow only; no data processing occurs during sign-in.
          </p>
        </div>
      </aside>
    </main>
  );
}
