"use client";

import type { ReactNode } from "react";
import Link from "next/link";

export function ErrorScreen({
  code,
  title,
  description,
  action = "Return home",
  href = "/",
  actions,
}: {
  code: string;
  title: string;
  description: string;
  action?: string;
  href?: string;
  actions?: ReactNode;
}) {
  const [statusCode, status = "Service unavailable"] = code
    .split("·")
    .map((part) => part.trim());

  return (
    <main className="site-container error-screen" id="main-content">
      <section aria-labelledby="error-title" className="error-card">
        <p className="error-code">
          <span className="error-code-number">{statusCode}</span>
          <span>{status}</span>
        </p>
        <h1 id="error-title">{title}</h1>
        <p className="error-description">{description}</p>
        <div className="error-actions">
          {actions ?? (
            <>
              <Link className="button button-dark" href={href}>
                {action}
              </Link>
              {href !== "/" && (
                <Link className="text-link" href="/">
                  Go to the homepage
                </Link>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
