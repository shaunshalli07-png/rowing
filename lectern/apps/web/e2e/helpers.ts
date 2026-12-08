import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

// Needs the local Supabase stack. Emails are caught by Mailpit.
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

export function newEmail(): string {
  return `e2e-${randomUUID()}@example.test`;
}

export async function signInLink(request: APIRequestContext, email: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await request.get(`${MAILPIT}/api/v1/search`, {
          params: { query: `to:${email}` },
        });
        const { messages } = (await search.json()) as { messages: { ID: string }[] };
        const latest = messages[0];
        if (!latest) return false;
        const message = await request.get(`${MAILPIT}/api/v1/message/${latest.ID}`);
        const { HTML } = (await message.json()) as { HTML: string };
        link = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(HTML)?.[1]?.replaceAll("&amp;", "&");
        return Boolean(link);
      },
      { message: `sign in email for ${email}`, timeout: 15_000 },
    )
    .toBe(true);
  return link as string;
}

export async function requestLink(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
}

// Signs in a brand new presenter and leaves the page on the deck list.
export async function signInAsNewPresenter(
  page: Page,
  request: APIRequestContext,
): Promise<string> {
  const email = newEmail();
  await requestLink(page, email);
  await page.goto(await signInLink(request, email));
  await page.getByRole("button", { name: "Continue to Lectern" }).click();
  await expect(page).toHaveURL(/\/app$/);
  return email;
}
