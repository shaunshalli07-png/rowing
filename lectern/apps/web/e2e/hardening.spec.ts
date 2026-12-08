import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  MCQ,
  buildDeck,
  buildQuizDeck,
  createSession,
  presenterAction,
  signInAsNewPresenter,
  slideImage,
} from "./helpers";

const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true };

async function expectAccessible(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.html}`),
    what,
  ).toEqual([]);
}

// A made-up network address for one test, so its wrong guesses are counted
// apart from every other test's (they all really come from one address).
const network = () =>
  `203.0.113.${1 + Math.floor(Math.random() * 250)}, 10.${Math.floor(Math.random() * 250)}.0.1`;

test.describe("hardening", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once, with phone contexts");

  test("wrong join codes are limited for each network, right ones are not", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildQuizDeck(page));
    const guesser = await browser.newContext({
      extraHTTPHeaders: { "x-forwarded-for": network() },
    });
    const join = (code: string) => guesser.request.post("/api/join", { data: { code } });

    // Thirty wrong guesses in a minute are answered normally.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const reply = await join(String(100000 + attempt));
      expect(reply.status(), `guess ${attempt + 1}`).toBe(404);
    }
    // After that the network is refused, even with the right code.
    const blocked = await join("999999");
    expect(blocked.status()).toBe(429);
    expect(blocked.headers()["retry-after"]).toBe("60");
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe(
      "too_many_attempts",
    );
    expect((await join(session.join_code)).status()).toBe(429);

    // A lecture theatre on another address joins freely: 40 people, one IP.
    const theatre = { "x-forwarded-for": network() };
    const joins = await Promise.all(
      Array.from({ length: 40 }, async () => {
        const context = await browser.newContext({ extraHTTPHeaders: theatre });
        const reply = await context.request.post("/api/join", {
          data: { code: session.join_code },
        });
        await context.close();
        return reply.status();
      }),
    );
    expect(joins.every((status) => status === 201)).toBe(true);
    await presenterAction(page, session.id, "end");
  });

  test("answers are limited for each participant, not for the room", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildQuizDeck(page), { mode: "student_paced" });
    await presenterAction(page, session.id, "start");

    const join = async () => {
      const context = await browser.newContext(PHONE);
      const reply = await context.request.post("/api/join", { data: { code: session.join_code } });
      expect(reply.status()).toBe(201);
      return context.request;
    };
    const eager = await join();
    const state = (await (await eager.get(`/api/s/${session.id}/paced`)).json()) as {
      items: { id: string }[];
    };
    const answer = (who: typeof eager, text: string) =>
      who.post(`/api/s/${session.id}/responses`, {
        data: { session_item_id: state.items[2]!.id, payload: { text } },
      });

    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await answer(eager, `Answer ${attempt}`)).status(), `answer ${attempt + 1}`).toBe(
        200,
      );
    }
    const refused = await answer(eager, "One too many");
    expect(refused.status()).toBe(429);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "too_many_answers",
    );
    // Someone else in the same room is not affected.
    expect((await answer(await join(), "Mine")).status()).toBe(200);
    await presenterAction(page, session.id, "end");
  });

  test("the participant view says when the phone is offline and recovers", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slideImage));
    await presenterAction(page, session.id, "start");

    const context = await browser.newContext(PHONE);
    const phone = await context.newPage();
    await phone.goto(`/j/${session.join_code}`);
    await expect(phone.getByAltText("Slide one")).toBeVisible();
    await expect(phone.getByTestId("offline-banner")).toHaveCount(0);

    await context.setOffline(true);
    await expect(phone.getByTestId("offline-banner")).toContainText("You are offline");
    await expectAccessible(phone, "phone, offline");
    // The presenter moves on while the phone is away.
    await presenterAction(page, session.id, "next");
    await presenterAction(page, session.id, "next");

    await context.setOffline(false);
    await expect(phone.getByTestId("offline-banner")).toHaveCount(0);
    await expect(phone.getByText(MCQ.prompt)).toBeVisible();

    // The whole question can be answered from the keyboard.
    await phone.getByRole("radio", { name: "Mitochondria" }).focus();
    await phone.keyboard.press("Space");
    const sendButton = phone.getByRole("button", { name: "Send answer" });
    for (let presses = 0; presses < 8; presses += 1) {
      await phone.keyboard.press("Tab");
      if (await sendButton.evaluate((button) => button === document.activeElement)) break;
    }
    await expect(sendButton).toBeFocused();
    await phone.keyboard.press("Enter");
    await expect(phone.getByText("Answer sent.")).toBeVisible();
    await presenterAction(page, session.id, "end");
  });

  test("public pages are accessible and carry the security headers", async ({ page }) => {
    for (const path of ["/", "/join", "/privacy", "/sign-in", "/no-such-page"]) {
      const response = await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page, path);
      const headers = response!.headers();
      expect(headers["x-content-type-options"], path).toBe("nosniff");
      expect(headers["x-frame-options"], path).toBe("DENY");
      expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
      expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    }
    expect((await page.goto("/no-such-page"))!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

    // The join page links to the privacy page, which says what is kept.
    await page.goto("/join");
    await page.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByText("We do not store your IP address.")).toBeVisible();
  });

  test("retention can be changed, and the account deleted with everything in it", async ({
    page,
    request,
  }) => {
    const email = await signInAsNewPresenter(page, request);
    const deckId = await buildDeck(page, slideImage);
    const session = await createSession(page, deckId);

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    const select = page.getByLabel("Delete participant data after");
    await expect(select).toHaveValue("12");
    await expectAccessible(page, "settings");
    await select.selectOption("3");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Delete participant data after")).toHaveValue("3");

    // Only the listed periods are accepted.
    const odd = await page.request.patch("/api/workspace", { data: { retention_months: 7 } });
    expect(odd.status()).toBe(400);
    // Deleting needs the confirmation phrase.
    const unconfirmed = await page.request.delete("/api/workspace", { data: {} });
    expect(unconfirmed.status()).toBe(400);
    expect((await page.request.get(`/api/decks/${deckId}/items`)).status()).toBe(200);

    const remove = page.getByRole("button", { name: "Delete my account and all data" });
    await expect(remove).toBeDisabled();
    await page.getByLabel(/Type "delete everything"/).fill("delete everything");
    await remove.click();
    await expect(page).toHaveURL(/\/$/);

    // Signed out, and nothing of theirs is left to join.
    expect((await page.request.get(`/api/decks/${deckId}/items`)).status()).toBe(401);
    const join = await request.post("/api/join", { data: { code: session.join_code } });
    expect(join.status()).toBe(404);
    expect(email).toContain("@");
  });
});
