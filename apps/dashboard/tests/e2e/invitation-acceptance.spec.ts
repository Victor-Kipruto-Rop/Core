import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const token = "invitation-token-for-browser-acceptance-0001";
const workspace = {
  id: "workspace-invited",
  name: "Research",
  slug: "research",
  description: "Invitation browser fixture.",
  status: "active",
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};
const invitation = {
  status: "pending",
  email: "analyst@example.test",
  workspace_name: workspace.name,
  role_name: "Analyst",
  invited_by: "Workspace Owner",
  expires_at: "2027-01-01T00:00:00Z",
};

async function mockInvitationApi(
  page: Page,
  options: {
    profile?: {
      id: string;
      email: string;
      display_name: string;
      status: string;
      email_verified: boolean;
    };
    previewStatus?: "pending" | "accepted" | "expired" | "revoked" | "invalid";
  } = {},
) {
  let acceptanceCount = 0;
  await page.route("**/api/backend/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/backend/", "");
    const respond = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ data, meta: { request_id: "invitation-e2e" } }),
      });

    if (path === "invitations/preview") {
      const body = request.postDataJSON() as { token: string };
      expect(body.token).toBe(token);
      if (options.previewStatus === "invalid") {
        return route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Invitation not found." }),
        });
      }
      return respond({
        ...invitation,
        status: options.previewStatus ?? "pending",
      });
    }
    if (path === "auth/me") {
      if (!options.profile) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Sign in is required." }),
        });
      }
      return respond(options.profile);
    }
    if (path === "invitations/accept" && request.method() === "POST") {
      const body = request.postDataJSON() as { token: string };
      expect(body.token).toBe(token);
      acceptanceCount += 1;
      return respond({
        workspace_id: workspace.id,
        status: "accepted",
        already_accepted: false,
      });
    }
    if (path === "workspaces") return respond([workspace]);
    if (path === "invitations/pending") return respond([]);
    if (path === `workspaces/${workspace.id}/context`) {
      return respond({
        workspace_id: workspace.id,
        role: "analyst",
        permissions: ["workspace.read", "data_sources.read"],
        onboarding_completed: true,
      });
    }
    if (path === `workspaces/${workspace.id}/notifications`) {
      return respond({
        items: [],
        total: 0,
        limit: Number(url.searchParams.get("limit") ?? "25"),
        offset: Number(url.searchParams.get("offset") ?? "0"),
      });
    }
    if (path === `workspaces/${workspace.id}/notifications/unread-count`) {
      return respond({ count: 0 });
    }
    if (path === `workspaces/${workspace.id}/notifications/stream`) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": ready\n\n",
      });
    }
    if (path === `workspaces/${workspace.id}/summary`) {
      return respond({
        data_sources: 0,
        pipelines: null,
        datasets: null,
        pipeline_runs: null,
        failed_runs: null,
      });
    }
    return respond([]);
  });
  return () => acceptanceCount;
}

test("recipient reviews and accepts an email invitation before entering the workspace", async ({
  page,
}) => {
  const acceptanceCount = await mockInvitationApi(page, {
    profile: {
      id: "user-invited",
      email: invitation.email,
      display_name: "Invited Analyst",
      status: "active",
      email_verified: true,
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/invitations/accept?token=${token}`);

  await expect(
    page.getByRole("heading", { name: "Accept workspace invitation" }),
  ).toBeVisible();
  await expect(page.getByText("Research", { exact: true })).toBeVisible();
  await expect(page.getByText("Analyst", { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(
    page.getByRole("heading", { name: "Invitation accepted" }),
  ).toBeVisible();
  expect(acceptanceCount()).toBe(1);

  await page.getByRole("link", { name: "Open Core" }).click();
  await expect(page).toHaveURL(/\/w\/research\/overview$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const viewportWidths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(viewportWidths.document).toBeLessThanOrEqual(viewportWidths.viewport);
});

test("invitation acceptance page meets accessibility checks on mobile", async ({
  page,
}) => {
  await mockInvitationApi(page, {
    profile: {
      id: "user-invited",
      email: invitation.email,
      display_name: "Invited Analyst",
      status: "active",
      email_verified: true,
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/invitations/accept?token=${token}`);
  await expect(
    page.getByRole("heading", { name: "Accept workspace invitation" }),
  ).toBeVisible();
  const accessibility = await new AxeBuilder({ page })
    .exclude("#nextjs-portal")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("unauthenticated recipient can choose sign-in or registration without losing the invitation", async ({
  page,
}) => {
  await mockInvitationApi(page);
  await page.goto(`/invitations/accept?token=${token}`);

  const signIn = page.getByRole("link", { name: "Sign in" });
  const register = page.getByRole("link", {
    name: "Create an account with the invited email",
  });
  await expect(signIn).toBeVisible();
  await expect(register).toBeVisible();

  for (const link of [signIn, register]) {
    const authUrl = new URL(
      (await link.getAttribute("href")) ?? "",
      page.url(),
    );
    const returnTo = authUrl.searchParams.get("returnTo");
    expect(returnTo).toBe(`/invitations/accept?token=${token}`);
  }
  await expect(page).not.toHaveURL(/token=/);
});

test("a different signed-in identity must switch to the invited account", async ({
  page,
}) => {
  const acceptanceCount = await mockInvitationApi(page, {
    profile: {
      id: "user-other",
      email: "different@example.test",
      display_name: "Other User",
      status: "active",
      email_verified: true,
    },
  });
  await page.goto(`/invitations/accept?token=${token}`);

  await expect(
    page.getByRole("heading", { name: "Use the invited account" }),
  ).toBeVisible();
  const switchAccount = page.getByRole("link", { name: /switch account/i });
  const authUrl = new URL(
    (await switchAccount.getAttribute("href")) ?? "",
    page.url(),
  );
  expect(authUrl.searchParams.get("prompt")).toBe("login");
  expect(authUrl.searchParams.get("returnTo")).toBe(
    `/invitations/accept?token=${token}`,
  );
  expect(acceptanceCount()).toBe(0);
});

for (const status of ["expired", "revoked"] as const) {
  test(`a ${status} invitation cannot be accepted`, async ({ page }) => {
    const acceptanceCount = await mockInvitationApi(page, {
      previewStatus: status,
    });
    await page.goto(`/invitations/accept?token=${token}`);

    await expect(
      page.getByRole("heading", {
        name:
          status === "expired" ? "Invitation expired" : "Invitation revoked",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Accept invitation" }),
    ).toHaveCount(0);
    expect(acceptanceCount()).toBe(0);
  });
}

test("an invalid invitation token cannot be accepted", async ({ page }) => {
  const acceptanceCount = await mockInvitationApi(page, {
    previewStatus: "invalid",
  });
  await page.goto(`/invitations/accept?token=${token}`);

  await expect(
    page.getByRole("heading", { name: "Invitation link unavailable" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Accept invitation" }),
  ).toHaveCount(0);
  expect(acceptanceCount()).toBe(0);
});

test("an already accepted invitation does not create another membership", async ({
  page,
}) => {
  const acceptanceCount = await mockInvitationApi(page, {
    profile: {
      id: "user-invited",
      email: invitation.email,
      display_name: "Invited Analyst",
      status: "active",
      email_verified: true,
    },
    previewStatus: "accepted",
  });
  await page.goto(`/invitations/accept?token=${token}`);

  await expect(
    page.getByRole("heading", { name: "Invitation accepted" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Accept invitation" }),
  ).toHaveCount(0);
  expect(acceptanceCount()).toBe(0);
});
