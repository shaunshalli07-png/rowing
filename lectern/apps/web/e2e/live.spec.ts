import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  MCQ,
  buildDeck,
  createSession,
  presenterAction,
  signInAsNewPresenter,
  slideImage,
} from "./helpers";

const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true };

async function newPhone(browser: Browser, blockRealtime = false) {
  const context = await browser.newContext(PHONE);
  const blocked = { count: 0 };
  if (blockRealtime) {
    // No socket at all: the phone must keep up by polling.
    await context.routeWebSocket(/realtime/, (socket) => {
      blocked.count += 1;
      void socket.close();
    });
  }
  return { context, page: await context.newPage(), blocked };
}

async function joinByCode(page: Page, code: string) {
  await page.goto("/join");
  await page.getByLabel("Session code").fill(code);
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page).toHaveURL(new RegExp(`/j/${code}/live$`));
}

const choose = async (page: Page, option: string) => {
  await page.getByRole("radio", { name: option }).click();
  await page.getByRole("button", { name: /Send answer|Change answer/ }).click();
  await expect(page.getByText("Answer sent.")).toBeVisible();
};

test.describe("live session", () => {
  // The presenter console is a desktop screen. Phones are sized per context.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once, with phone contexts");

  test("three participants follow the presenter through slides and a question", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signInAsNewPresenter(page, request);
    await buildDeck(page, slideImage);

    // Present from the deck list.
    await page.goto("/app");
    await page.getByRole("button", { name: "Present Cell biology" }).click();
    await expect(page).toHaveURL(/\/app\/sessions\/[0-9a-f-]+\/console$/);
    const sessionId = /sessions\/([0-9a-f-]+)\//.exec(page.url())![1]!;
    const code = (await page.getByTestId("join-code").innerText()).replace(/\s/g, "");
    expect(code).toMatch(/^\d{6}$/);

    // Projector view, as a second window of the presenter's browser.
    const screen = await page.context().newPage();
    await screen.goto(`/app/sessions/${sessionId}/screen`);
    await expect(screen.getByTestId("join-code")).toHaveText(
      `${code.slice(0, 3)} ${code.slice(3)}`,
    );

    // Two phones join in the lobby: one types the code, one scans the QR code.
    const one = await newPhone(browser);
    const two = await newPhone(browser);
    await joinByCode(one.page, code);
    await two.page.goto(`/j/${code}`);
    await expect(two.page).toHaveURL(new RegExp(`/j/${code}/live$`));
    for (const phone of [one, two]) await expect(phone.page.getByText("You are in")).toBeVisible();
    await expect(page.getByTestId("participant-count")).toHaveText("2");

    // Start: everyone sees the first slide.
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page.getByTestId("position")).toHaveText("1 of 4");
    for (const phone of [one, two]) {
      await expect(phone.page.getByAltText("Slide one")).toBeVisible();
    }
    await expect(screen.getByAltText("Slide one")).toBeVisible();
    await expect(screen.getByTestId("badge-code")).toBeVisible();

    // Next slide with the button, then a third phone joins mid-session and
    // sees the current item within two seconds.
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(one.page.getByAltText("Slide two")).toBeVisible();
    const three = await newPhone(browser);
    const joined = await three.context.request.post("/api/join", { data: { code } });
    expect(joined.status()).toBe(201);
    await three.page.goto(`/j/${code}/live`);
    await expect(three.page.getByAltText("Slide two")).toBeVisible({ timeout: 2_000 });
    await expect(page.getByTestId("participant-count")).toHaveText("3");

    // Clicker key to the question, which opens on arrival.
    await page.locator("body").press("PageDown");
    await expect(page.getByTestId("item-status")).toHaveText(/open/i);
    const phones = [one, two, three];
    for (const phone of phones) {
      await expect(phone.page.getByText(MCQ.prompt)).toBeVisible();
      await expect(phone.page.getByText("Correct answer")).toHaveCount(0);
    }
    await expect(screen.getByText(MCQ.prompt)).toBeVisible();

    await choose(one.page, "Mitochondria");
    await choose(two.page, "Nucleus");
    await choose(three.page, "Mitochondria");
    await expect(page.getByTestId("response-count")).toHaveText("3");
    const count = (id: string) => page.locator(`[data-option-id="${id}"] [data-count]`);
    await expect(count("a")).toHaveText("2 (67%)");
    await expect(count("b")).toHaveText("1 (33%)");
    await expect(count("c")).toHaveText("0 (0%)");

    // A changed answer replaces the old one.
    await choose(two.page, "Ribosome");
    await expect(count("b")).toHaveText("0 (0%)");
    await expect(count("c")).toHaveText("1 (33%)");
    await expect(page.getByTestId("response-count")).toHaveText("3");

    // Close, then reveal, with the keyboard.
    await page.locator("body").press("c");
    await expect(page.getByTestId("item-status")).toHaveText(/closed/i);
    for (const phone of phones) {
      await expect(phone.page.getByText("Answers closed.")).toBeVisible();
      await expect(phone.page.getByRole("radio").first()).toBeDisabled();
    }
    await page.locator("body").press("r");
    await expect(page.getByTestId("item-status")).toHaveText(/revealed/i);
    for (const phone of phones) {
      const correct = phone.page.locator('[data-option-id="a"]');
      await expect(correct).toContainText("Correct answer");
      await expect(correct).toContainText("2 (67%)");
      await expect(phone.page.getByText(MCQ.explanation)).toBeVisible();
    }
    await expect(one.page.getByText("You got it right.")).toBeVisible();
    await expect(two.page.getByText("Not quite.")).toBeVisible();
    await expect(two.page.locator('[data-option-id="c"]')).toContainText("Your answer");
    await expect(screen.locator('[data-option-id="a"]')).toContainText("Correct answer");

    // On to the last slide, back and forward again.
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(one.page.getByAltText("Slide four")).toBeVisible();
    await page.getByRole("button", { name: "Previous" }).click();
    await expect(one.page.getByText("You got it right.")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByTestId("position")).toHaveText("4 of 4");

    // A reload on a phone comes back to the same place as the same participant.
    await two.page.reload();
    await expect(two.page.getByAltText("Slide four")).toBeVisible();
    await expect(page.getByTestId("participant-count")).toHaveText("3");

    // End.
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "End session" }).click();
    await expect(page.getByTestId("session-summary")).toContainText("Ended");
    for (const phone of phones) {
      await expect(phone.page.getByText("This session has ended")).toBeVisible();
    }
    for (const phone of phones) await phone.context.close();
  });

  test("with Realtime blocked, participants still follow within five seconds", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(90_000);
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slideImage));

    const phone = await newPhone(browser, true);
    await joinByCode(phone.page, session.join_code);
    await expect(phone.page.getByText("You are in")).toBeVisible();

    // The presenter drives over HTTP, so nothing but polling can tell the phone.
    const follows = async (action: string, text: string | RegExp, alt = false) => {
      await presenterAction(page, session.id, action);
      const target = alt ? phone.page.getByAltText(text) : phone.page.getByText(text);
      await expect(target).toBeVisible({ timeout: 5_000 });
    };
    await follows("start", "Slide one", true);
    await follows("next", "Slide two", true);
    await follows("next", MCQ.prompt);
    await choose(phone.page, "Nucleus");
    await follows("close", "Answers closed.");
    await follows("reveal", "Not quite.");
    await follows("next", "Slide four", true);
    await follows("end", "This session has ended");

    // The block was real: the phone did try to open a socket.
    expect(phone.blocked.count).toBeGreaterThan(0);
    await phone.context.close();
  });

  test("with polling blocked, Realtime alone keeps participants in step", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(90_000);
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slideImage));

    const phone = await newPhone(browser);
    // The version poll is the only fallback, so without it only a broadcast
    // can tell the phone that something changed.
    await phone.context.route("**/api/s/*/version", (route) => route.abort());
    await joinByCode(phone.page, session.join_code);
    await expect(phone.page.getByText("You are in")).toBeVisible();
    // Give the socket a moment to subscribe before the first change.
    await phone.page.waitForTimeout(1_500);

    const follows = async (action: string, target: () => ReturnType<Page["getByText"]>) => {
      await presenterAction(page, session.id, action);
      await expect(target()).toBeVisible({ timeout: 2_000 });
    };
    await follows("start", () => phone.page.getByAltText("Slide one"));
    await follows("next", () => phone.page.getByAltText("Slide two"));
    await follows("next", () => phone.page.getByText(MCQ.prompt));
    await follows("close", () => phone.page.getByText("Answers closed."));
    await follows("reveal", () => phone.page.getByText("Correct answer"));
    await phone.context.close();
  });

  test("a wrong code is explained, and a phone that never joined is joined by the link", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slideImage));

    const phone = await newPhone(browser);
    await phone.page.goto("/join");
    await phone.page.getByLabel("Session code").fill("000000");
    await phone.page.getByRole("button", { name: "Join" }).click();
    await expect(phone.page.locator("#join-problem")).toBeVisible();
    await expect(phone.page).toHaveURL(/\/join$/);

    await phone.page.goto(`/j/${session.join_code}/live`);
    // Opening the live page without having joined joins through the deep link.
    await expect(phone.page).toHaveURL(new RegExp(`/j/${session.join_code}/live$`));
    await expect(phone.page.getByText("You are in")).toBeVisible();
    await phone.context.close();
  });
});
