import AxeBuilder from "@axe-core/playwright";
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

async function expectAccessible(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.html}`),
    what,
  ).toEqual([]);
}

async function joinNamed(browser: Browser, code: string, name: string) {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto(`/j/${code}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page).toHaveURL(new RegExp(`/j/${code}/live$`));
  return page;
}

const choose = async (page: Page, option: string) => {
  await page.getByRole("radio", { name: option }).click();
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Answer sent.")).toBeVisible();
};

test.describe("after the session", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once, with phone contexts");

  test("lost flags, scroll back, report, CSV, review packs and deletion", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(240_000);
    await signInAsNewPresenter(page, request);
    // Slide one, slide two, a marked question, slide four.
    const session = await createSession(page, await buildDeck(page, slideImage), {
      identity_mode: "named",
    });
    await page.goto(`/app/sessions/${session.id}/console`);

    const zoe = await joinNamed(browser, session.join_code, "Zoë 学生");
    const ben = await joinNamed(browser, session.join_code, "Ben");
    const quiet = await joinNamed(browser, session.join_code, "=Chidi");
    await page.getByRole("button", { name: "Start session" }).click();
    const next = () => page.getByRole("button", { name: "Next", exact: true }).click();

    // "I'm lost" on the first slide: two people, then one changes their mind.
    const lostButton = (phone: Page) => phone.getByRole("button", { name: "I'm lost" });
    await expect(zoe.getByAltText("Slide one")).toBeVisible();
    await expect(page.getByTestId("lost-count")).toHaveText("0");
    await lostButton(zoe).click();
    await expect(lostButton(zoe)).toHaveAttribute("aria-pressed", "true");
    await lostButton(ben).click();
    await expect(page.getByTestId("lost-count")).toHaveText("2");
    await lostButton(ben).click();
    await expect(lostButton(ben)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("lost-count")).toHaveText("1");
    // The flag survives a reload of the phone.
    await zoe.reload();
    await expect(lostButton(zoe)).toHaveAttribute("aria-pressed", "true");
    await expectAccessible(zoe, "phone on a slide");

    // No review pack while the session is running.
    const early = await zoe.request.get(`/api/s/${session.id}/review`);
    expect(early.status()).toBe(409);
    expect(await early.text()).not.toContain("correct_option_ids");

    // Slide two: the flag belongs to the slide, so it starts clear.
    await next();
    await expect(zoe.getByAltText("Slide two")).toBeVisible();
    await expect(lostButton(zoe)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("lost-count")).toHaveText("0");

    // The question. Scroll back shows slides already seen, and only those.
    await next();
    await expect(zoe.getByText(MCQ.prompt)).toBeVisible();
    await expect(lostButton(zoe)).toHaveCount(0);
    const history = (await (await zoe.request.get(`/api/s/${session.id}/history`)).json()) as {
      slides: { position: number; alt_text: string }[];
    };
    expect(history.slides.map((slide) => slide.alt_text)).toEqual(["Slide one", "Slide two"]);
    await zoe.getByRole("button", { name: "Earlier slides" }).click();
    await expect(zoe.getByAltText("Slide two")).toBeVisible();
    await zoe.getByRole("button", { name: "Earlier", exact: true }).click();
    await expect(zoe.getByAltText("Slide one")).toBeVisible();
    await expect(zoe.getByRole("button", { name: "Earlier", exact: true })).toBeDisabled();
    await expectAccessible(zoe, "phone, earlier slides");
    await zoe.getByRole("button", { name: "Back to live" }).click();
    await expect(zoe.getByText(MCQ.prompt)).toBeVisible();

    await choose(zoe, "Mitochondria");
    await choose(ben, "Nucleus");
    await expect(page.getByTestId("response-count")).toHaveText("2");

    // The last slide: one more flag, then the end.
    await next();
    await expect(ben.getByAltText("Slide four")).toBeVisible();
    await lostButton(ben).click();
    await expect(page.getByTestId("lost-count")).toHaveText("1");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "End session" }).click();
    await expect(page.getByText("This session has ended")).toBeVisible();
    expect((await ben.request.post(`/api/s/${session.id}/lost`, { data: {} })).status()).toBe(409);

    // The report matches what happened.
    await page.getByRole("link", { name: "Open the report" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/sessions/${session.id}/report$`));
    await expect(page.getByTestId("stat-participants")).toHaveText("3");
    await expect(page.getByTestId("stat-active")).toHaveText("2 (67%)");
    await expect(page.getByTestId("stat-questions")).toHaveText("1");
    await expect(page.getByTestId("item-summary")).toHaveText(
      "2 people answered (67%). 1 correct (50%).",
    );
    const heat = page.getByTestId("heatmap").locator("li");
    await expect(heat).toHaveCount(3);
    expect(
      await heat.evaluateAll((all) => all.map((cell) => cell.getAttribute("data-lost"))),
    ).toEqual(["1", "0", "1"]);
    const table = page.getByTestId("participants-table");
    await expect(table.getByRole("row", { name: /Zoë 学生/ })).toContainText("1 of 1");
    await expect(table.getByRole("row", { name: /^Ben/ })).toContainText("0 of 1");
    await expect(table.getByRole("row", { name: /=Chidi/ })).toContainText("No marked questions");
    await expectAccessible(page, "report");
    const report = (await (
      await page.request.get(`/api/sessions/${session.id}/report`)
    ).json()) as {
      report: { items: { response_count: number; lost_count: number }[] };
    };
    expect(report.report.items.map((item) => item.response_count)).toEqual([0, 0, 2, 0]);
    expect(report.report.items.map((item) => item.lost_count)).toEqual([1, 0, 0, 1]);

    // CSV: a byte order mark, UTF-8 intact, one row for each response.
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download CSV" }).click();
    expect((await download).suggestedFilename()).toBe("Cell-biology-responses.csv");
    const csv = await page.request.get(`/api/sessions/${session.id}/export.csv`);
    expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
    const bytes = await csv.body();
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = bytes.toString("utf8").slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("Item,Type,Question,Participant,Answer,Correct,Answered at (UTC)");
    expect(lines[1]).toMatch(/^3,mcq,Which organelle makes ATP\?,Zoë 学生,Mitochondria,Yes,\d{4}-/);
    expect(lines[2]).toMatch(/^3,mcq,Which organelle makes ATP\?,Ben,Nucleus,No,\d{4}-/);

    // Review packs: each person sees their own answers and the right ones.
    await expect(zoe.getByText("This session has ended")).toBeVisible();
    await zoe.getByRole("link", { name: "Open your review pack" }).click();
    await expect(zoe).toHaveURL(new RegExp(`/r/${session.id}$`));
    await expect(zoe.getByTestId("review-summary")).toHaveText(
      "You answered 1 of 1 question and got 1 of 1 marked answers right.",
    );
    await expect(zoe.getByText("Your answer: Mitochondria")).toBeVisible();
    await expect(zoe.getByTestId("marking")).toContainText("You got it right.");
    await expect(zoe.getByTestId("marking")).toContainText(MCQ.explanation);
    await expect(zoe.getByAltText("Slide four")).toBeAttached();
    await expectAccessible(zoe, "review pack");

    await ben.goto(`/r/${session.id}`);
    await expect(ben.getByText("Your answer: Nucleus")).toBeVisible();
    await expect(ben.getByTestId("marking")).toContainText("Not quite.");
    await expect(ben.getByTestId("marking")).toContainText("Correct answer: Mitochondria");
    await quiet.goto(`/r/${session.id}`);
    await expect(quiet.getByText("Your answer: you did not answer.")).toBeVisible();

    // Nobody else can open one: there is no way to name another participant.
    const stranger = await (await browser.newContext(PHONE)).newPage();
    const refused = await stranger.request.get(`/api/s/${session.id}/review`);
    expect(refused.status()).toBe(401);
    expect(await refused.text()).not.toContain("Mitochondria");
    const guessed = await stranger.request.get(`/api/s/${session.id}/review`, {
      headers: { "x-review-token": "x".repeat(43) },
    });
    expect(guessed.status()).toBe(401);
    await stranger.goto(`/r/${session.id}`);
    await expect(stranger.getByText("This review pack is not available here")).toBeVisible();
    // A cookie from a different session does not help either.
    const elsewhere = await createSession(page, await buildDeck(page, slideImage));
    const visitor = await (await browser.newContext(PHONE)).newPage();
    await visitor.goto(`/j/${elsewhere.join_code}`);
    await expect(visitor).toHaveURL(/\/live$/);
    expect((await visitor.request.get(`/api/s/${session.id}/review`)).status()).toBe(401);
    await presenterAction(page, elsewhere.id, "end");

    // A saved link opens the same pack on a device with no cookie.
    await zoe.getByRole("button", { name: "Get a link to this page" }).click();
    const link = await zoe.getByTestId("review-link").innerText();
    expect(link).toContain(`/r/${session.id}#t=`);
    const later = await (await browser.newContext(PHONE)).newPage();
    await later.goto(link);
    await expect(later.getByText("Your answer: Mitochondria")).toBeVisible();
    // A link cannot be used to make another link.
    await expect(later.getByRole("button", { name: "Get a link to this page" })).toHaveCount(0);
    expect(
      (await later.request.post(`/api/s/${session.id}/review-link`, { data: {} })).status(),
    ).toBe(401);

    // Deleting the session removes it, its report and every review pack.
    await page.goto("/app");
    const row = page.locator(`[data-session="${session.id}"]`);
    await expect(row).toContainText("Ended");
    await expect(row).toContainText("3 participants");
    page.once("dialog", (dialog) => void dialog.accept());
    await row.getByRole("button", { name: /Delete session/ }).click();
    await expect(row).toHaveCount(0);
    expect((await page.request.get(`/api/sessions/${session.id}/report`)).status()).toBe(404);
    expect((await page.request.get(`/api/sessions/${session.id}/export.csv`)).status()).toBe(404);
    expect((await zoe.request.get(`/api/s/${session.id}/review`)).status()).toBe(404);
    expect((await page.request.delete(`/api/sessions/${session.id}`)).status()).toBe(404);
    await page.goto(`/app/sessions/${session.id}/report`);
    await expect(page.getByText(/not found|could not be found/i).first()).toBeVisible();
  });

  test("a presenter cannot read or delete another presenter's session", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slideImage));

    const context = await browser.newContext();
    const intruder = await context.newPage();
    await signInAsNewPresenter(intruder, context.request);
    for (const path of ["report", "export.csv", "progress"]) {
      const reply = await intruder.request.get(`/api/sessions/${session.id}/${path}`);
      expect(reply.status(), path).toBe(404);
    }
    expect((await intruder.request.delete(`/api/sessions/${session.id}`)).status()).toBe(404);
    // Still there for its owner.
    expect((await page.request.get(`/api/sessions/${session.id}/report`)).status()).toBe(200);
    // Signed out: nothing at all.
    expect((await request.get(`/api/sessions/${session.id}/report`)).status()).toBe(401);
    expect((await request.delete(`/api/sessions/${session.id}`)).status()).toBe(401);
  });
});
