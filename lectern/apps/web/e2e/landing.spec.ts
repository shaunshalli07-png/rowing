import { expect, test } from "@playwright/test";

test("landing page offers joining and presenter sign in", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Lectern" })).toBeVisible();
  await expect(page.getByLabel("Join a session")).toBeVisible();
  await expect(page.getByRole("button", { name: "Join" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to present" })).toHaveAttribute(
    "href",
    "/app",
  );
});

test("landing page fits a 320 px wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
