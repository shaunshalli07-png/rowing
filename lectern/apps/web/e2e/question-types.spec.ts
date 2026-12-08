import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { buildQuestionDeck, createSession, signInAsNewPresenter } from "./helpers";

const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true };

async function joinPhone(browser: Browser, code: string) {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto(`/j/${code}`);
  await expect(page).toHaveURL(new RegExp(`/j/${code}/live$`));
  return { context, page };
}

const send = async (page: Page) => {
  await page.getByRole("button", { name: /Send answer|Change answer/ }).click();
  await expect(page.getByText("Answer sent.")).toBeVisible();
};

// No accessibility violations that axe can detect, on the whole page.
async function expectAccessible(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.html}`),
    what,
  ).toEqual([]);
}

test.describe("every question type", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once, with phone contexts");

  test("goes through open, close and reveal, with moderation and accessible results", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(240_000);
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildQuestionDeck(page));
    await page.goto(`/app/sessions/${session.id}/console`);
    const screen = await page.context().newPage();
    await screen.goto(`/app/sessions/${session.id}/screen`);

    const one = await joinPhone(browser, session.join_code);
    const two = await joinPhone(browser, session.join_code);
    const phones = [one.page, two.page];
    await expect(page.getByTestId("participant-count")).toHaveText("2");
    await page.getByRole("button", { name: "Start session" }).click();

    const status = page.getByTestId("item-status");
    const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
    const close = async () => {
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(status).toHaveText("Closed");
      for (const phone of phones) await expect(phone.getByText("Answers closed.")).toBeVisible();
    };
    const reveal = async () => {
      await page.getByRole("button", { name: "Reveal", exact: true }).click();
      await expect(status).toHaveText("Answer revealed");
    };
    // What a phone and the projector are sent, as text, to search for leaks.
    const phoneState = async (phone: Page) =>
      (await phone.request.get(`/api/s/${session.id}/state`)).text();
    const itemId = async () =>
      (
        (await (await one.page.request.get(`/api/s/${session.id}/state`)).json()) as {
          item: { id: string };
        }
      ).item.id;
    const projectorResults = async () =>
      (await page.request.get(`/api/sessions/${session.id}/results?item=${await itemId()}`)).text();
    const everyScreen = async (what: string) => {
      await expectAccessible(page, `console, ${what}`);
      await expectAccessible(screen, `projector, ${what}`);
      await expectAccessible(one.page, `phone, ${what}`);
    };

    // ---- Multiple select ----
    await expect(status).toHaveText("Open for answers");
    for (const phone of phones) {
      await expect(phone.getByText("Which of these are organelles?")).toBeVisible();
      await expect(phone.getByText("Choose all that apply.")).toBeVisible();
    }
    await expectAccessible(one.page, "phone, multiple select open");
    await one.page.getByRole("checkbox", { name: "Mitochondria" }).click();
    await one.page.getByRole("checkbox", { name: "Nucleus" }).click();
    await send(one.page);
    await two.page.getByRole("checkbox", { name: "Mitochondria" }).click();
    await two.page.getByRole("checkbox", { name: "Glucose" }).click();
    await send(two.page);
    const count = (id: string) => page.locator(`[data-option-id="${id}"] [data-count]`);
    await expect(count("a")).toHaveText("2 (100%)");
    await expect(count("b")).toHaveText("1 (50%)");
    await expect(count("c")).toHaveText("1 (50%)");
    await expect(page.getByTestId("response-count")).toHaveText("2");
    expect(await phoneState(one.page)).not.toContain("correct_option_ids");
    await close();
    await reveal();
    await expect(one.page.getByText("You got it right.")).toBeVisible();
    await expect(two.page.getByText("Not quite.")).toBeVisible();
    await expect(two.page.locator('[data-option-id="b"]')).toContainText("Correct answer");
    await expect(two.page.getByText("Glucose is a sugar.")).toBeVisible();
    await expect(screen.locator('[data-option-id="a"]')).toContainText("Correct answer");
    await everyScreen("multiple select revealed");

    // ---- Rating (answers cannot be changed) ----
    await next();
    for (const phone of phones) {
      await expect(phone.getByText("How confident are you?")).toBeVisible();
    }
    await expectAccessible(one.page, "phone, rating open");
    await one.page.getByRole("radio", { name: "5, Certain" }).click();
    await send(one.page);
    // allow_change is off: no second go.
    await expect(one.page.getByRole("button", { name: /Send answer|Change answer/ })).toHaveCount(
      0,
    );
    await expect(one.page.getByRole("radio", { name: "2", exact: true })).toBeDisabled();
    await two.page.getByRole("radio", { name: "2", exact: true }).click();
    await send(two.page);
    await expect(page.getByTestId("rating-mean")).toHaveText("3.5");
    await expect(page.locator('[data-value="5"] [data-count]')).toHaveText("1 (50%)");
    await expect(page.locator('[data-value="3"] [data-count]')).toHaveText("0 (0%)");
    await expect(screen.getByTestId("rating-mean")).toHaveText("3.5");

    // The results toggle hides them on the projector only.
    // The box follows the server's reply, so click and then wait for it.
    const toggle = page.getByLabel("Show results on the projector");
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(screen.getByText("Results are hidden for now.")).toBeVisible();
    await expect(screen.getByTestId("rating-mean")).toHaveCount(0);
    await expect(page.getByTestId("rating-mean")).toHaveText("3.5");
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(screen.getByTestId("rating-mean")).toHaveText("3.5");

    await close();
    await reveal();
    await expect(two.page.getByTestId("rating-mean")).toHaveText("3.5");
    await expect(two.page.locator('[data-value="2"]')).toContainText("Your answer");
    await everyScreen("rating revealed");

    // ---- Word cloud (two entries each, profanity filter on) ----
    await next();
    for (const phone of phones) {
      await expect(phone.getByText("One word for this lecture")).toBeVisible();
      await expect(phone.getByPlaceholder("Entry 2")).toBeVisible();
      await expect(phone.getByPlaceholder("Entry 3")).toHaveCount(0);
    }
    await expectAccessible(one.page, "phone, word cloud open");
    await one.page.getByPlaceholder("Entry 1").fill("shit");
    await one.page.getByRole("button", { name: "Send answer" }).click();
    await expect(one.page.getByText("not allowed in this session")).toBeVisible();
    await one.page.getByPlaceholder("Entry 1").fill("  Mitochondria ");
    await one.page.getByPlaceholder("Entry 2").fill("zebra");
    await send(one.page);
    await two.page.getByPlaceholder("Entry 1").fill("mitochondria");
    await two.page.getByPlaceholder("Entry 2").fill("ATP");
    await send(two.page);
    const word = (text: string) => page.locator(`[data-word="${text}"]`);
    await expect(word("mitochondria")).toContainText("2 people");
    await expect(word("zebra")).toContainText("1 person");
    await expect(screen.getByTestId("word-cloud")).toContainText("zebra");

    // Hide a word: gone from the projector within two seconds.
    await page.getByRole("button", { name: "Hide the word zebra" }).click();
    await expect(screen.getByTestId("word-cloud")).not.toContainText("zebra", { timeout: 5_000 });
    await expect(screen.getByTestId("word-cloud")).toContainText("mitochondria");
    await expect(word("zebra")).toContainText("(hidden)");
    expect(await projectorResults()).not.toContain("zebra");
    await close();
    await reveal();
    for (const phone of phones) {
      await expect(phone.getByTestId("word-cloud")).toContainText("mitochondria");
      await expect(phone.getByTestId("word-cloud")).not.toContainText("zebra");
    }
    // The other phone is never sent the hidden word. Its author still sees
    // their own answer.
    expect(await phoneState(two.page)).not.toContain("zebra");
    await expect(one.page.getByText("Your answer: mitochondria, zebra")).toBeVisible();
    await everyScreen("word cloud revealed");

    // ---- Free text ----
    await next();
    for (const phone of phones) {
      await expect(phone.getByText("What is still unclear?")).toBeVisible();
    }
    await expectAccessible(one.page, "phone, free text open");
    await one.page.getByPlaceholder("Your answer").fill("The <b>Krebs</b> cycle & its steps");
    await send(one.page);
    await two.page.getByPlaceholder("Your answer").fill("Something unkind");
    await send(two.page);
    const entries = page.locator("[data-entry-id]");
    await expect(entries).toHaveCount(2);
    // Markup typed by a participant is shown as text, not run as HTML.
    await expect(entries.filter({ hasText: "<b>Krebs</b>" })).toHaveCount(1);
    await expect(page.locator("[data-entry-id] b")).toHaveCount(0);
    await expect(screen.getByText("Something unkind")).toBeVisible();

    await entries
      .filter({ hasText: "Something unkind" })
      .getByRole("button", { name: "Hide this answer" })
      .click();
    await expect(screen.getByText("Something unkind")).toHaveCount(0, { timeout: 5_000 });
    await expect(screen.getByText("The <b>Krebs</b> cycle & its steps")).toBeVisible();
    expect(await projectorResults()).not.toContain("unkind");
    // The console still has it, marked hidden, and can bring it back.
    const consoleResults = await page.request.get(
      `/api/sessions/${session.id}/results?view=console&item=${await itemId()}`,
    );
    expect(await consoleResults.text()).toContain('"hidden":true');
    await expect(entries.filter({ hasText: "Something unkind" })).toContainText("(hidden)");

    await close();
    await reveal();
    await expect(one.page.getByText("The <b>Krebs</b> cycle & its steps").first()).toBeVisible();
    await expect(one.page.locator("[data-entry-id]")).toHaveCount(1);
    expect(await phoneState(one.page)).not.toContain("unkind");
    await everyScreen("free text revealed");

    // Shown again: back on every screen.
    await entries
      .filter({ hasText: "Something unkind" })
      .getByRole("button", { name: "Show this answer" })
      .click();
    await expect(screen.getByText("Something unkind")).toBeVisible({ timeout: 5_000 });
    await expect(one.page.locator("[data-entry-id]")).toHaveCount(2);

    // ---- Multiple choice, reopened after closing ----
    await next();
    await one.page.getByRole("radio", { name: "Nucleus" }).click();
    await send(one.page);
    await close();
    await page.getByRole("button", { name: "Reopen" }).click();
    await expect(status).toHaveText("Open for answers");
    await one.page.getByRole("radio", { name: "Mitochondria" }).click();
    await send(one.page);
    await expect(count("a")).toHaveText("1 (100%)");
    await reveal();
    await expect(one.page.getByText("You got it right.")).toBeVisible();
    await expect(two.page.getByText("Correct answer")).toBeVisible();
    await everyScreen("multiple choice revealed");

    await one.context.close();
    await two.context.close();
  });
});
