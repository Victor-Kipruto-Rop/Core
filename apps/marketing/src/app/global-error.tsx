"use client";

import "./globals.css";
import Link from "next/link";
import { ErrorScreen } from "@/components/error-screen";

export default function GlobalError() {
  return (
    <html lang="en">
      <body>
        <ErrorScreen
          code="500 · Server error"
          description="The page could not be completed. Try again later."
          title="This page hit an unexpected error."
          actions={
            <Link className="button button-dark" href="/">
              Return home
            </Link>
          }
        />
      </body>
    </html>
  );
}
