import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, makeImage, RED, test, upload } from "./helpers";

const PAGES = ["/", "/form-agent", "/compress-image", "/resize-image", "/images-to-pdf", "/pdf-to-images", "/compress-pdf"];

test("finds tools by search and opens one", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Search tools").fill("50kb photo");
  await expect(page.getByRole("main").getByRole("link", { name: /Compress image to KB/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /PDF to JPG/ })).toBeHidden();
  await page.getByLabel("Search tools").fill("zzz");
  await expect(page.getByText("No tool matches that search")).toBeVisible();
  await page.getByLabel("Search tools").fill("");
  await page.getByRole("main").getByRole("link", { name: /PDF to JPG/ }).click();
  await expect(page).toHaveURL(/\/pdf-to-images$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PDF to JPG or PNG");
});

test("opens every tool from the navigation bar and marks the current one", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Tools" });
  await expect(nav.getByRole("link")).toHaveCount(PAGES.length - 1);
  for (const path of PAGES.slice(1)) {
    await nav.locator(`a[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", path);
  }
  await page.reload();
  await expect(nav.locator('[aria-current="page"]')).toBeInViewport({ ratio: 0.9 });
});

test("remembers the chosen theme", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /dark mode/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

for (const path of PAGES) {
  test(`${path} is accessible and fits a small phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}

test("a filled-in tool with a result is accessible and fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/resize-image");
  await upload(page, [{ name: "a-very-long-file-name-from-a-phone-camera-20260101.jpg", buffer: await makeImage(page, 400, 300, RED, RED) }]);
  await page.getByLabel("Keep the original proportions").uncheck();
  await page.getByLabel("Width").fill("200");
  await page.getByLabel("Height").fill("230");
  await page.getByLabel("Maximum size").fill("50");
  await page.getByLabel("Minimum size").fill("49");
  await page.getByRole("button", { name: "Resize" }).click();
  await expect(page.getByRole("heading", { name: /Ready/ })).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

/** Holds back the page's scripts, as a slow phone or connection would, until release() is called. */
async function delayScripts(page: Page): Promise<() => void> {
  let release = () => {};
  const ready = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/_next/static/**/*.js", async (route) => {
    await ready;
    await route.continue();
  });
  return release;
}

test("keeps a file chosen before the page's scripts are ready", async ({ page }) => {
  await page.goto("/");
  const buffer = await makeImage(page, 400, 300, RED, RED);
  const release = await delayScripts(page);
  await page.goto("/compress-image", { waitUntil: "commit" });
  await upload(page, [{ name: "early.jpg", buffer }]);
  await expect(page.getByText("early.jpg")).toBeHidden();
  release();
  await expect(page.getByText("early.jpg")).toBeVisible();
});

test("keeps a search typed before the page's scripts are ready", async ({ page }) => {
  const release = await delayScripts(page);
  await page.goto("/", { waitUntil: "commit" });
  await page.getByLabel("Search tools").fill("signature");
  release();
  await expect(page.getByRole("main").getByRole("link", { name: /PDF to JPG/ })).toBeHidden();
  await expect(page.getByLabel("Search tools")).toHaveValue("signature");
});
