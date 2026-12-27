"use client";

import { useState } from "react";
import Link from "next/link";
import { Section } from "@/components/ui/page";

export function AccountDeletion() {
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  const [signOutUrl, setSignOutUrl] = useState<string | null>(null);

  async function requestDeletion() {
    if (pending || requested || confirmation !== "DELETE") return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE" }),
        cache: "no-store",
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const code =
          result && typeof result === "object" && "error" in result
            ? result.error
            : null;
        setError(
          code === "ACCOUNT_OWNS_WORKSPACE"
            ? "Transfer ownership of your workspaces before requesting deletion."
            : response.status === 503
              ? "Account deletion is temporarily unavailable. Contact support if needed."
              : "The deletion request was not confirmed. Check your account status before retrying.",
        );
        return;
      }
      // A successful response acknowledges the request, not completed removal
      // from every upstream identity system.
      setRequested(true);
      setConfirmation("");
      if (
        result &&
        typeof result === "object" &&
        "data" in result &&
        result.data &&
        typeof result.data === "object" &&
        "logout_url" in result.data &&
        typeof result.data.logout_url === "string"
      ) {
        const url = new URL(result.data.logout_url);
        const identityOrigin = process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER
          ? new URL(process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER).origin
          : null;
        if (
          !url.username &&
          !url.password &&
          (url.origin === window.location.origin ||
            (url.protocol === "https:" && url.origin === identityOrigin))
        ) {
          setSignOutUrl(url.href);
        }
      }
    } catch {
      setError(
        "The deletion request could not be confirmed. Check your account status before retrying.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Section
      title="Delete account"
      description="Request removal of your personal Core account. Workspace ownership must be transferred first. Workspace records are not deleted by this action."
    >
      {requested ? (
        <div className="inline-alert" role="status">
          <p>
            Account deletion requested. Upstream identity removal may still be
            pending.
          </p>
          {signOutUrl ? (
            <a href={signOutUrl}>Finish signing out</a>
          ) : (
            <Link href="/">Return to sign-in</Link>
          )}
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void requestDeletion();
          }}
        >
          <p className="settings-copy">
            This action removes your access and anonymizes your application
            account. Type DELETE to confirm.
          </p>
          <label className="form-field">
            <span>Confirm account deletion</span>
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
              disabled={pending}
            />
          </label>
          <button
            className="button button-danger"
            type="submit"
            disabled={confirmation !== "DELETE" || pending}
          >
            {pending ? "Requesting deletion…" : "Request account deletion"}
          </button>
          {error && (
            <p className="inline-alert error-alert" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Section>
  );
}
