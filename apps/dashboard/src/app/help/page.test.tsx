import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HelpPage from "./page";

describe("dashboard help page", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("links to the configured public documentation portal", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "https://docs.example.test/docs");

    render(<HelpPage />);

    expect(
      screen.getByRole("link", { name: "Open Core documentation" }),
    ).toHaveAttribute("href", "https://docs.example.test/docs/");
    expect(
      screen.getByRole("link", { name: "Dashboard guide" }),
    ).toHaveAttribute("href", "https://docs.example.test/docs/dashboard-guide");
    expect(
      screen.getByRole("link", { name: "Getting started" }),
    ).toHaveAttribute("href", "https://docs.example.test/docs/getting-started");
    expect(
      screen.getByRole("link", { name: "Deployment API reference" }),
    ).toHaveAttribute("href", "https://docs.example.test/docs/api");
    expect(
      screen.getByRole("link", { name: "API route guide" }),
    ).toHaveAttribute("href", "https://docs.example.test/docs/api-reference");
  });

  it("explains when a documentation portal URL is not configured", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "");

    render(<HelpPage />);

    expect(screen.getByRole("status")).toHaveTextContent(
      /documentation link is not configured/i,
    );
  });

  it("links to the configured public system status page", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "");
    vi.stubEnv("NEXT_PUBLIC_STATUS_URL", "https://status.example.test/status");

    render(<HelpPage />);

    expect(screen.getByRole("link", { name: "System status" })).toHaveAttribute(
      "href",
      "https://status.example.test/status",
    );
  });

  it("derives the status page from the documentation portal when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "https://docs.example.test/docs");
    vi.stubEnv("NEXT_PUBLIC_STATUS_URL", "");

    render(<HelpPage />);

    expect(screen.getByRole("link", { name: "System status" })).toHaveAttribute(
      "href",
      "https://docs.example.test/status",
    );
  });

  it("rejects non-HTTP documentation URLs", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "javascript:alert(1)");

    expect(() => render(<HelpPage />)).toThrow(
      "NEXT_PUBLIC_DOCS_URL must use http or https",
    );
  });

  it("rejects documentation URLs outside the /docs path", () => {
    vi.stubEnv("NEXT_PUBLIC_DOCS_URL", "https://docs.example.test/");

    expect(() => render(<HelpPage />)).toThrow(
      "NEXT_PUBLIC_DOCS_URL must point to the public /docs path without credentials or query parameters",
    );
  });
});
