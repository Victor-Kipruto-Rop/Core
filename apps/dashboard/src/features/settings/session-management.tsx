"use client";

import { useCallback, useEffect, useState } from "react";
import { Monitor } from "lucide-react";
import { Section } from "@/components/ui/page";
import type { SessionSummary } from "@/lib/auth/session-store";

export function SessionManagement() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "legacy" | "error">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setState("loading");
    setSessions([]);
    try {
      const response = await fetch("/api/auth/sessions", { cache: "no-store" });
      if (response.status === 409) {
        setState("legacy");
        return;
      }
      if (!response.ok) throw new Error("Session list unavailable");
      const data = (await response.json()) as { sessions: SessionSummary[] };
      setSessions(data.sessions);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function revoke(id?: string) {
    if (
      !window.confirm(
        id
          ? "Sign out this other Core dashboard session?"
          : "Sign out all tracked Core dashboard sessions, including this one?",
      )
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(
        id ? "/api/auth/sessions/revoke" : "/api/auth/sessions/revoke-all",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(id ? { session_id: id } : {}),
        },
      );
      if (!response.ok) throw new Error("Revocation not confirmed");
      if (!id) {
        window.location.assign("/");
        return;
      }
      setNotice("Other Core dashboard session signed out.");
      await load();
    } catch {
      setNotice(
        "Sign-out could not be confirmed. Refresh the session list before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section
      title="Dashboard sessions"
      description="Manage Core dashboard sign-ins separately from your identity provider."
    >
      <p className="settings-copy">
        Only sessions created after session inventory was enabled are listed.
        Earlier sign-ins may still exist. This does not sign out your identity
        provider or revoke separate API credentials.
      </p>
      {state === "loading" && <p role="status">Checking dashboard sessions…</p>}
      {state === "legacy" && (
        <div role="status" className="inline-alert info-alert">
          Sign out and sign in again to enable session inventory.
        </div>
      )}
      {state === "error" && (
        <div role="alert" className="inline-alert error-alert">
          Session information could not be loaded.
        </div>
      )}
      {state === "ready" &&
        sessions.map((session) => (
          <div className="settings-card" key={session.id}>
            <span className="settings-icon">
              <Monitor size={18} />
            </span>
            <div className="settings-content">
              <strong>
                {session.current
                  ? "Current session"
                  : "Other dashboard session"}
              </strong>
              <small>
                Created {new Date(session.createdAt * 1000).toLocaleString()}
              </small>
              <small>
                Expires {new Date(session.expiresAt * 1000).toLocaleString()}{" "}
                unless refreshed
              </small>
            </div>
            {!session.current && (
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={() => void revoke(session.id)}
              >
                Sign out session
              </button>
            )}
          </div>
        ))}
      {state === "ready" && !sessions.length && (
        <p role="status">No tracked dashboard sessions returned.</p>
      )}
      <div className="permission-list">
        <button
          type="button"
          className="button button-secondary"
          disabled={busy || state === "loading"}
          onClick={() => void load()}
        >
          Refresh sessions
        </button>
        {state === "ready" && (
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => void revoke()}
          >
            Sign out all tracked sessions
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
    </Section>
  );
}
