"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui/feedback";
import { BrandLogo } from "@/components/branding/brand-logo";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard route error", { digest: error.digest });
  }, [error.digest]);
  return (
    <main className="page-content" id="main-content">
      <BrandLogo size={36} />
      <ErrorState error={error} onRetry={reset} />
    </main>
  );
}
