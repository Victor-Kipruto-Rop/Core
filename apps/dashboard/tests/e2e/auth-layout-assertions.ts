import { expect, type Page } from "@playwright/test";

export async function expectSingleColumn(page: Page, provider = true) {
  const panel = page.locator(provider ? ".core-auth-panel" : ".auth-panel");
  const content = panel.locator(provider ? ".core-auth-content" : ".auth-form");
  await expect(panel).toHaveCount(1);
  await expect(content).toBeVisible();
  await expect(
    page.locator(
      ".core-auth-visual, .auth-visual, [data-motion-toggle], .auth-motion-toggle",
    ),
  ).toHaveCount(0);
  const geometry = await content.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      centered:
        Math.abs(
          rect.left + rect.width / 2 - document.documentElement.clientWidth / 2,
        ) <= 2,
      bounded: rect.width <= 440.5 && rect.width > 0,
      borderless: [
        "borderTopWidth",
        "borderRightWidth",
        "borderBottomWidth",
        "borderLeftWidth",
      ].every(
        (property) =>
          style.getPropertyValue(
            property.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()),
          ) === "0px",
      ),
      transparent: style.backgroundColor === "rgba(0, 0, 0, 0)",
      noShadow: style.boxShadow === "none",
      noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  expect(geometry).toEqual({
    centered: true,
    bounded: true,
    borderless: true,
    transparent: true,
    noShadow: true,
    noOverflow: true,
  });
}
