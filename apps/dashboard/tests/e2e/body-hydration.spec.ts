import { expect, test } from "@playwright/test";

test("a pre-hydration body marker does not trigger a hydration warning", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.route("**/legal", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      "<body",
      '<body __processed_a21b2acd-57a3-462b-9ae9-2c117c4fe530__="true"',
    );
    await route.fulfill({ response, body });
  });

  await page.goto("/legal");
  await expect(
    page.getByRole("heading", { name: "Legal information" }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  expect(
    errors.filter((error) => error.includes("hydrated but some attributes")),
  ).toEqual([]);
});
