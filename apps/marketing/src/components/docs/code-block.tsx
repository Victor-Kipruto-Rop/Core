"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

export function DocsCodeBlock({
  code,
  language,
  children,
}: {
  code: string;
  language: string;
  children: ReactNode;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="docs-code-block">
      <div className="docs-code-toolbar">
        <span>{language || "text"}</span>
        <button
          aria-label={copyState === "copied" ? "Code copied" : "Copy code"}
          onClick={copyCode}
          type="button"
        >
          {copyState === "copied" ? (
            <Check aria-hidden="true" size={14} />
          ) : (
            <Copy aria-hidden="true" size={14} />
          )}
          {copyState === "copied"
            ? "Copied"
            : copyState === "error"
              ? "Copy unavailable"
              : "Copy"}
        </button>
      </div>
      <pre>
        <code>{children}</code>
      </pre>
      {copyState === "error" && (
        <span className="docs-code-feedback" role="status">
          Clipboard access is unavailable in this browser context.
        </span>
      )}
    </div>
  );
}
