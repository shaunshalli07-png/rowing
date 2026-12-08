import { expect, test } from "@playwright/test";
import { newEmail, requestLink, signInLink } from "./helpers";

test("the presenter area is closed to signed out visitors", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in to present" })).toBeVisible();
});

test("an invalid email address shows an inline message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill("not-an-email");
  await page.getByRole("button", { name: "Email me a sign in link" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
});

test("a new presenter signs in by magic link, sees an empty deck list and signs out", async ({
  page,
  request,
}) => {
  const email = newEmail();

  await requestLink(page, email);

  await page.goto(await signInLink(request, email));
  await page.getByRole("button", { name: "Continue to Lectern" }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Your decks" })).toBeVisible();
  await expect(page.getByText("No decks yet")).toBeVisible();

  // A signed in presenter is sent past the sign in page.
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/app$/);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("a used sign in link cannot be used again", async ({ page, request, browser }) => {
  const email = newEmail();
  await requestLink(page, email);

  const link = await signInLink(request, email);
  await page.goto(link);
  await page.getByRole("button", { name: "Continue to Lectern" }).click();
  await expect(page).toHaveURL(/\/app$/);

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link);
  await otherPage.getByRole("button", { name: "Continue to Lectern" }).click();
  await expect(otherPage).toHaveURL(/\/sign-in\?error=link$/);
  await expect(otherPage.getByText("expired or was already used")).toBeVisible();
  await other.close();
});
