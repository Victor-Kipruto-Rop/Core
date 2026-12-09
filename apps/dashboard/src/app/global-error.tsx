"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui/feedback";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unrecoverable dashboard error", { digest: error.digest });
  }, [error.digest]);

  return (
    <html lang="en">
      <body>
        <main className="page-content" id="main-content">
          <ErrorState error={error} onRetry={reset} />
        </main>
      </body>
    </html>
  );
}
