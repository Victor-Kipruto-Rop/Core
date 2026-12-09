"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Building2, LoaderCircle, MailCheck } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/branding/brand-logo";
import {
  api,
  type InvitationPreview,
  type UserProfile,
} from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";

type LoadFailure = "missing" | "unavailable" | "service" | null;

function authHref(
  token: string,
  endpoint: "login" | "register",
  promptLogin = false,
) {
  const returnTo = `/invitations/accept?token=${encodeURIComponent(token)}`;
  const query = new URLSearchParams({ returnTo });
  if (promptLogin) query.set("prompt", "login");
  return `/api/auth/${endpoint}?${query}`;
}

export function InvitationAcceptance() {
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loadFailure, setLoadFailure] = useState<LoadFailure>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    const url = new URL(window.location.href);
    const invitationToken = url.searchParams.get("token");
    setToken(invitationToken);
    if (url.searchParams.has("token")) {
      url.searchParams.delete("token");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
    setTokenLoaded(true);
  }, []);

  useEffect(() => {
    const invitationToken = token;
    if (!invitationToken) {
      if (tokenLoaded) {
        setLoadFailure("missing");
        setLoading(false);
      }
      return;
    }
    const inviteToken = invitationToken;

    let active = true;
    async function loadInvitation() {
      setLoading(true);
      setLoadFailure(null);
      setLoadError(null);
      setAcceptError(null);
      setNeedsSignIn(false);
      setProfile(null);

      if (inviteToken.length < 32 || inviteToken.length > 128) {
        setLoadFailure("unavailable");
        setLoading(false);
        return;
      }

      try {
        const response = await api.invitationPreview(inviteToken);
        if (!active) return;
        setPreview(response.data);
        if (
          response.data.status === "pending" ||
          response.data.status === "accepted"
        ) {
          try {
            const currentProfile = await api.me();
            if (active) setProfile(currentProfile);
          } catch (error) {
            if (!active) return;
            if (error instanceof ApiError && error.status === 401) {
              setNeedsSignIn(true);
            } else {
              setLoadFailure("service");
              setLoadError(errorMessage(error));
            }
          }
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) {
          setLoadFailure("unavailable");
        } else {
          setLoadFailure("service");
          setLoadError(errorMessage(error));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInvitation();
    return () => {
      active = false;
    };
  }, [loadAttempt, token, tokenLoaded]);

  async function acceptInvitation() {
    if (!token) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      await api.acceptInvitation(token);
      setAccepted(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setProfile(null);
        setNeedsSignIn(true);
      } else {
        setAcceptError(errorMessage(error));
      }
    } finally {
      setAccepting(false);
    }
  }

  const emailMatches =
    profile?.email.toLowerCase() === preview?.email.toLowerCase();
  const invitationAccepted = accepted || preview?.status === "accepted";
  const invalidMessage =
    loadFailure === "unavailable"
      ? "This invitation link is invalid, expired or no longer active."
      : "This invitation link is unavailable.";
  let title = "Accept workspace invitation";
  let description = "Review the invitation details before joining.";
  if (!tokenLoaded || loading) {
    title = "Checking invitation";
    description = "Verifying the invitation and your account.";
  } else if (loadFailure === "missing" || loadFailure === "unavailable") {
    title = "Invitation link unavailable";
    description = invalidMessage;
  } else if (loadFailure === "service") {
    title = "Invitation could not be loaded";
    description = "The service could not verify this invitation.";
  } else if (preview?.status === "expired") {
    title = "Invitation expired";
    description = "Ask the workspace owner to send you a new invitation.";
  } else if (preview?.status === "revoked") {
    title = "Invitation revoked";
    description = "This invitation is no longer active.";
  } else if (needsSignIn) {
    title = invitationAccepted ? "Sign in to continue" : "Sign in to accept";
    description = invitationAccepted
      ? "Sign in with the invited email address to access this workspace."
      : "Use the email address this invitation was sent to.";
  } else if (profile && !emailMatches) {
    title = "Use the invited account";
    description = invitationAccepted
      ? `Sign in with ${preview?.email} to access this workspace.`
      : "This invitation can only be accepted by the invited email address.";
  } else if (profile && !profile.email_verified) {
    title = "Verify your email";
    description =
      "Verify the invited email address with your identity provider, then return here.";
  } else if (invitationAccepted) {
    title = "Invitation accepted";
    description = "Your account now has access to this workspace.";
  }

  return (
    <main className="entry-page" id="main-content">
      <section
        aria-labelledby="invitation-title"
        className="workspace-picker-card invitation-card"
      >
        <div className="entry-brand">
          <span className="brand-mark">
            <BrandLogo aria-hidden="true" />
          </span>
          <span>Core</span>
        </div>
        <span className="entry-icon">
          {invitationAccepted ? (
            <MailCheck aria-hidden="true" size={21} />
          ) : (
            <Building2 aria-hidden="true" size={21} />
          )}
        </span>
        <p className="eyebrow">Workspace invitation</p>
        <h1 id="invitation-title">{title}</h1>
        <p className="entry-description">{description}</p>

        {loading && (
          <div className="entry-loading" role="status">
            <LoaderCircle aria-hidden="true" className="spin" size={18} />
            Checking invitation access
          </div>
        )}

        {loadError && (
          <div className="inline-alert error-alert" role="alert">
            {loadError}
          </div>
        )}

        {preview && (
          <dl className="invitation-details">
            <div>
              <dt>Workspace</dt>
              <dd>{preview.workspace_name}</dd>
            </div>
            <div>
              <dt>Invited email</dt>
              <dd>{preview.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{preview.role_name}</dd>
            </div>
            <div>
              <dt>Invited by</dt>
              <dd>{preview.invited_by}</dd>
            </div>
            <div>
              <dt>Expires</dt>
              <dd>
                <time dateTime={preview.expires_at}>
                  {preview.expires_at
                    .replace("T", " ")
                    .replace("+00:00", " UTC")
                    .replace("Z", " UTC")}
                </time>
              </dd>
            </div>
          </dl>
        )}

        {acceptError && (
          <div className="inline-alert error-alert" role="alert">
            {acceptError}
          </div>
        )}

        {!loading && loadFailure === "service" && (
          <button
            className="button button-secondary invitation-action"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            type="button"
          >
            Try again
          </button>
        )}

        {!loading && !loadFailure && preview && (
          <div className="invitation-actions">
            {preview.status === "pending" && needsSignIn && token && (
              <>
                <a
                  className="button button-primary invitation-action"
                  href={authHref(token, "login")}
                >
                  Sign in <ArrowRight aria-hidden="true" size={16} />
                </a>
                <a
                  className="entry-secondary-link"
                  href={authHref(token, "register")}
                >
                  Create an account with the invited email
                </a>
              </>
            )}
            {preview.status === "accepted" && needsSignIn && token && (
              <a
                className="button button-primary invitation-action"
                href={authHref(token, "login")}
              >
                Sign in <ArrowRight aria-hidden="true" size={16} />
              </a>
            )}
            {preview.status === "pending" &&
              profile &&
              !emailMatches &&
              token && (
                <a
                  className="button button-primary invitation-action"
                  href={authHref(token, "login", true)}
                >
                  Switch account <ArrowRight aria-hidden="true" size={16} />
                </a>
              )}
            {preview.status === "accepted" &&
              profile &&
              !emailMatches &&
              token && (
                <a
                  className="button button-primary invitation-action"
                  href={authHref(token, "login", true)}
                >
                  Switch account <ArrowRight aria-hidden="true" size={16} />
                </a>
              )}
            {preview.status === "pending" &&
              profile &&
              emailMatches &&
              !profile.email_verified &&
              token && (
                <a
                  className="button button-primary invitation-action"
                  href={authHref(token, "login", true)}
                >
                  Continue to email verification
                  <ArrowRight aria-hidden="true" size={16} />
                </a>
              )}
            {preview.status === "accepted" &&
              profile &&
              emailMatches &&
              !profile.email_verified &&
              token && (
                <a
                  className="button button-primary invitation-action"
                  href={authHref(token, "login", true)}
                >
                  Continue to email verification
                  <ArrowRight aria-hidden="true" size={16} />
                </a>
              )}
            {preview.status === "pending" &&
              profile &&
              emailMatches &&
              profile.email_verified && (
                <button
                  className="button button-primary invitation-action"
                  disabled={accepting}
                  onClick={() => void acceptInvitation()}
                  type="button"
                >
                  {accepting ? "Accepting invitation…" : "Accept invitation"}
                </button>
              )}
            {invitationAccepted && profile && emailMatches && (
              <Link
                className="button button-primary invitation-action"
                href="/"
              >
                Open Core <ArrowRight aria-hidden="true" size={16} />
              </Link>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
