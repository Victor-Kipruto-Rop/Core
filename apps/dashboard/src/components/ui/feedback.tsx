import { AlertCircle, Boxes, LoaderCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { errorMessage } from "@/lib/api/errors";

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <LoaderCircle aria-hidden="true" className="spin" size={18} />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = "We couldn’t load this information",
  retryLabel = "Try again",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  retryLabel?: string;
}) {
  return (
    <div
      className="inline-alert error-alert"
      role="alert"
      aria-live="assertive"
    >
      <AlertCircle aria-hidden="true" size={18} />
      <div>
        <strong>{title}</strong>
        <p>{errorMessage(error)}</p>
        {onRetry && (
          <button className="text-button" onClick={onRetry} type="button">
            {retryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Boxes aria-hidden="true" size={20} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function AccessDenied({ href }: { href?: string }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <AlertCircle aria-hidden="true" size={20} />
      </span>
      <h2>Access restricted</h2>
      <p>Your workspace role doesn’t grant access to this information.</p>
      {href && (
        <Link className="button button-secondary" href={href}>
          Return to overview
        </Link>
      )}
    </div>
  );
}
