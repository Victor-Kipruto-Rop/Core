import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthExperience, type AuthErrorCode } from "./auth-experience";

vi.mock("./theme-selector", () => ({
  ThemeSelector: () => <button aria-label="Theme" type="button" />,
}));

const returnTo = "/w/acme/overview?source=auth-recovery";

const recoveryCases: Array<{
  error: AuthErrorCode;
  heading: string;
  action: string;
}> = [
  {
    error: "configuration_error",
    heading: "Sign-in couldn't be started",
    action: "Try again",
  },
  {
    error: "expired_session",
    heading: "Your sign-in session has expired",
    action: "Back to sign in",
  },
  {
    error: "invalid_transaction",
    heading: "We couldn't complete your sign-in",
    action: "Back to sign in",
  },
  {
    error: "restart_cookie",
    heading: "Restart your sign-in",
    action: "Restart sign-in",
  },
  {
    error: "email_verification_required",
    heading: "Verify your email",
    action: "Back to sign in",
  },
  {
    error: "temporarily_restricted",
    heading: "Temporarily restricted",
    action: "Try again",
  },
  {
    error: "account_disabled",
    heading: "Account unavailable",
    action: "Back to sign in",
  },
  {
    error: "account_conflict",
    heading: "We couldn't finish account setup",
    action: "Back to sign in",
  },
  {
    error: "provider_cancelled",
    heading: "Sign-in was cancelled",
    action: "Back to sign in",
  },
  {
    error: "provider_unavailable",
    heading: "Identity provider unavailable",
    action: "Try again",
  },
  {
    error: "service_unavailable",
    heading: "Authentication temporarily unavailable",
    action: "Try again",
  },
];

describe("authentication layout and recovery", () => {
  afterEach(() => cleanup());

  it("uses one form column with the theme control and legal navigation", () => {
    const { container } = render(<AuthExperience />);
    expect(container.querySelectorAll(".auth-panel")).toHaveLength(1);
    expect(container.querySelector(".auth-visual")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Theme" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/api/auth/login?returnTo=%2F",
    );
    expect(
      screen.getByRole("link", { name: "Create workspace account" }),
    ).toHaveAttribute("href", "/api/auth/register");
    expect(
      screen.getByRole("navigation", { name: "Legal" }),
    ).toBeInTheDocument();
  });

  it.each(recoveryCases)(
    "$error offers a safe sign-in recovery and preserves the workspace path",
    ({ error, heading, action }) => {
      render(<AuthExperience error={error} returnTo={returnTo} />);

      expect(
        screen.getByRole("heading", { name: heading }),
      ).toBeInTheDocument();
      expect(document.querySelector(".auth-shell")).toHaveClass("auth-shell");
      expect(document.querySelector(".auth-shell")?.children).toHaveLength(1);
      expect(
        screen.queryByRole("complementary", { name: "Core architecture" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: action })).toHaveAttribute(
        "href",
        `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`,
      );
    },
  );

  it("renders sign-in in the same single-column authentication shell", () => {
    render(<AuthExperience />);

    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect(document.querySelector(".auth-shell")?.children).toHaveLength(1);
    expect(
      screen.queryByRole("complementary", { name: "Core architecture" }),
    ).not.toBeInTheDocument();
  });

  it("explains how to resend verification and contact support for a restricted account", () => {
    const { rerender } = render(
      <AuthExperience error="email_verification_required" />,
    );

    expect(
      screen.getByText(/request a new verification email/i),
    ).toBeInTheDocument();

    rerender(<AuthExperience error="account_disabled" />);

    expect(
      screen.getByText(/contact your workspace administrator/i),
    ).toBeInTheDocument();
  });

  it("explains how to replace expired verification and password-recovery links", () => {
    render(<AuthExperience error="invalid_transaction" />);

    expect(
      screen.getByText(
        /If a verification or password-recovery link expired, restart sign-in to request a new link/i,
      ),
    ).toBeInTheDocument();
  });
});
