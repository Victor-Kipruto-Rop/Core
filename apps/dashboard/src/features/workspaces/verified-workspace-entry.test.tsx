import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { VerifiedWorkspaceEntry } from "./verified-workspace-entry";

const mocked = vi.hoisted(() => ({ identity: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/onboarding/research",
}));
vi.mock("@/lib/api/client", () => ({ api: { me: mocked.identity } }));
vi.mock("@/components/auth/auth-experience", () => ({
  AuthExperience: ({
    returnTo,
    error,
  }: {
    returnTo: string;
    error?: string;
  }) => (
    <a href={`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
      {error ?? "Sign in"}
    </a>
  ),
}));
afterEach(() => {
  cleanup();
  mocked.identity.mockReset();
});
function mount() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <VerifiedWorkspaceEntry>
        <h1>Workspace wizard</h1>
      </VerifiedWorkspaceEntry>
    </QueryClientProvider>,
  );
}
it("only mounts onboarding after verified identity is read", async () => {
  mocked.identity.mockResolvedValue({ email_verified: true });
  mount();
  expect(
    screen.queryByRole("heading", { name: "Workspace wizard" }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole("heading", { name: "Workspace wizard" }),
  ).toBeInTheDocument();
});
it("preserves the standalone destination for sign-in", async () => {
  mocked.identity.mockRejectedValue(
    new ApiError("Sign in", 401, "AUTHENTICATION_REQUIRED", null),
  );
  mount();
  expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/api/auth/login?returnTo=%2Fonboarding%2Fresearch",
  );
  expect(
    screen.queryByRole("heading", { name: "Workspace wizard" }),
  ).not.toBeInTheDocument();
});
it("does not mount the wizard for an unverified email", async () => {
  mocked.identity.mockResolvedValue({ email_verified: false });
  mount();
  expect(
    await screen.findByRole("link", { name: "email_verification_required" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Workspace wizard" }),
  ).not.toBeInTheDocument();
});
