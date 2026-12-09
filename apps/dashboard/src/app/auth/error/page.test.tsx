import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthenticationErrorPage from "./page";

vi.mock("@/components/auth/data-network", () => ({
  DataNetwork: () => <div aria-hidden="true" />,
}));

vi.mock("@/components/auth/theme-selector", () => ({
  ThemeSelector: () => <button aria-label="Theme" type="button" />,
}));

describe("authentication error page", () => {
  afterEach(() => cleanup());

  it("falls back to a safe root destination for an external return path", async () => {
    const page = await AuthenticationErrorPage({
      searchParams: Promise.resolve({
        reason: "provider_unavailable",
        returnTo: "//attacker.example",
      }),
    });

    render(page);

    expect(
      screen.getByRole("heading", { name: "Identity provider unavailable" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute(
      "href",
      "/api/auth/login?returnTo=%2F",
    );
  });

  it("uses the generic transaction recovery for unknown error reasons", async () => {
    const page = await AuthenticationErrorPage({
      searchParams: Promise.resolve({ reason: "unexpected-provider-detail" }),
    });

    render(page);

    expect(
      screen.getByRole("heading", {
        name: "We couldn't complete your sign-in",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /If a verification or password-recovery link expired, restart sign-in to request a new link/i,
      ),
    ).toBeInTheDocument();
  });
});
