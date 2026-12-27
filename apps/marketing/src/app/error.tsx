"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ErrorScreen } from "@/components/error-screen";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Marketing route failed to render.");
  }, []);

  return (
    <ErrorScreen
      code="500 · Server error"
      description="The page could not be completed. Try again or return to the homepage."
      title="This page hit an unexpected error."
      actions={
        <>
          <button className="button button-dark" onClick={reset} type="button">
            Try again
          </button>
          <Link className="text-link" href="/">
            Return home
          </Link>
        </>
      }
    />
  );
}
