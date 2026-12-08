import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  MCQ,
  QUIZ,
  buildQuizDeck,
  createSession,
  presenterAction,
  signInAsNewPresenter,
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

async function phone(browser: Browser) {
  const context = await browser.newContext(PHONE);
  return context.newPage();
}

// Chooses an option on the item being shown and sends it.
async function choose(page: Page, option: string) {
  await page.getByRole("radio", { name: option }).click();
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Answer sent.")).toBeVisible();
}

async function write(page: Page, text: string) {
  await page.getByPlaceholder("Your answer").fill(text);
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Answer sent.")).toBeVisible();
}

const goTo = (page: Page, item: number) =>
  page.getByRole("button", { name: new RegExp(`^Item ${item},`) }).click();

const pacedText = async (page: Page, sessionId: string) =>
  (await page.request.get(`/api/s/${sessionId}/paced`)).text();

const SECRETS = ["correct_option_ids", MCQ.explanation, QUIZ.secondExplanation];

test.describe("student-paced sessions", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once, with phone contexts");

  test("three named participants at different speeds match the progress grid", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(180_000);
    await signInAsNewPresenter(page, request);
    const deckId = await buildQuizDeck(page);

    // The presenter picks the options in the editor.
    await page.goto(`/app/decks/${deckId}`);
    await page.getByRole("button", { name: "Session options" }).click();
    await page.getByLabel(/Each person does/).check();
    await page.getByLabel(/^Named/).check();
    await expectAccessible(page, "session options dialog");
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page).toHaveURL(/\/app\/sessions\/[0-9a-f-]+\/console$/);
    const sessionId = page.url().split("/").at(-2)!;
    const code = (await page.getByTestId("join-code").innerText()).replace(/\s/g, "");

    // Named mode: the join page asks for a name before letting anyone in.
    const join = async (name: string) => {
      const device = await phone(browser);
      await device.goto(`/j/${code}`);
      await expect(device.getByLabel("Your name")).toBeVisible();
      await device.getByLabel("Your name").fill(name);
      await device.getByRole("button", { name: "Join" }).click();
      await expect(device).toHaveURL(new RegExp(`/j/${code}/live$`));
      await expect(device.getByText("Waiting for the presenter to start.")).toBeVisible();
      return device;
    };
    const amara = await join("Amara");
    const ben = await join("  Ben  ");
    const chidi = await join("Chidi");

    // A name is required, and limited to 40 characters.
    const nameless = await phone(browser);
    for (const display_name of [undefined, "   ", "x".repeat(41)]) {
      const reply = await nameless.request.post("/api/join", { data: { code, display_name } });
      expect(reply.status()).toBe(422);
    }

    // Nothing about the questions is sent before the start.
    expect(await pacedText(amara, sessionId)).not.toContain(MCQ.prompt);

    await page.getByRole("button", { name: "Start session" }).click();
    for (const device of [amara, ben, chidi]) {
      await expect(device.getByTestId("paced-progress")).toHaveText("Answered 0 of 3 questions");
    }

    // Amara does everything and finishes: right, wrong, free text.
    await choose(amara, "Mitochondria");
    await amara.getByRole("button", { name: "Next", exact: true }).click();
    await choose(amara, "Cytosine");
    await amara.getByRole("button", { name: "Next", exact: true }).click();
    await write(amara, "Base pairing");
    await expect(amara.getByTestId("paced-progress")).toHaveText("Answered 3 of 3 questions");
    await amara.getByRole("button", { name: "Finish" }).click();
    await expect(amara.getByRole("alertdialog")).toContainText("You have answered 3 of 3");
    await amara.getByRole("button", { name: "Yes, finish" }).click();
    await expect(amara.getByText("You have finished. Your answers are locked.")).toBeVisible();

    // Ben answers only the first question, wrongly.
    await choose(ben, "Nucleus");

    // Chidi skips the first, answers the last two out of order, then changes one.
    await goTo(chidi, 3);
    await write(chidi, "Organelles");
    await goTo(chidi, 2);
    await choose(chidi, "Cytosine");
    await chidi.getByRole("radio", { name: "Thymine" }).click();
    await chidi.getByRole("button", { name: "Change answer" }).click();
    await expect(chidi.getByText("Answer sent.")).toBeVisible();
    await expect(chidi.getByTestId("paced-progress")).toHaveText("Answered 2 of 3 questions");
    // Backing out of the finish confirmation changes nothing.
    await chidi.getByRole("button", { name: "Finish" }).click();
    await chidi.getByRole("button", { name: "Keep answering" }).click();
    await expect(chidi.getByRole("alertdialog")).toHaveCount(0);

    // The grid matches what each of them did.
    const grid = page.getByTestId("progress-grid");
    const row = (name: string) => grid.locator(`tr[data-participant="${name}"]`);
    const cells = async (name: string) =>
      row(name)
        .locator("td[data-cell]")
        .evaluateAll((all) => all.map((cell) => cell.getAttribute("data-cell")));
    await expect.poll(() => cells("Amara")).toEqual(["correct", "incorrect", "answered"]);
    await expect.poll(() => cells("Ben")).toEqual(["incorrect", "none", "none"]);
    await expect.poll(() => cells("Chidi")).toEqual(["none", "correct", "answered"]);
    await expect(row("Amara").locator("td[data-finished]")).toHaveText("Yes");
    await expect(row("Ben").locator("td[data-finished]")).toHaveText("Not yet");
    await expectAccessible(page, "console with the progress grid");
    await expectAccessible(chidi, "phone, answering");

    // Instant feedback is off: no answer key data reaches a phone before the end.
    for (const device of [amara, ben, chidi]) {
      const sent = await pacedText(device, sessionId);
      for (const secret of SECRETS) expect(sent).not.toContain(secret);
      expect(sent).not.toContain('"is_correct":true');
      expect(sent).not.toContain('"is_correct":false');
      await expect(device.getByTestId("marking")).toHaveCount(0);
    }
    const state = (await (await ben.request.get(`/api/s/${sessionId}/paced`)).json()) as {
      items: { id: string }[];
    };
    const reply = await ben.request.post(`/api/s/${sessionId}/responses`, {
      data: { session_item_id: state.items[2]!.id, payload: { text: "Ribosomes" } },
    });
    expect(reply.status()).toBe(200);
    const replyText = await reply.text();
    expect(replyText).not.toContain("feedback");
    for (const secret of SECRETS) expect(replyText).not.toContain(secret);
    await expect.poll(() => cells("Ben")).toEqual(["incorrect", "none", "answered"]);

    // Amara has finished, so her answers are locked.
    const locked = await amara.request.post(`/api/s/${sessionId}/responses`, {
      data: { session_item_id: state.items[1]!.id, payload: { option_ids: ["b"] } },
    });
    expect(locked.status()).toBe(409);
    expect(((await locked.json()) as { error: { code: string } }).error.code).toBe(
      "already_finished",
    );

    // The presenter cannot step through items in this mode.
    const stepped = await presenterAction(page, sessionId, "next").catch((error: Error) => error);
    expect(String(stepped)).toContain("409");

    // Ending the activity locks every answer and releases the marking.
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "End activity" }).click();
    await expect(page.getByText("This session has ended")).toBeVisible();
    await expect(ben.getByText("This session has ended. Your answers are below.")).toBeVisible();
    const late = await ben.request.post(`/api/s/${sessionId}/responses`, {
      data: { session_item_id: state.items[1]!.id, payload: { option_ids: ["b"] } },
    });
    expect(late.status()).toBe(409);
    await goTo(ben, 1);
    await expect(ben.getByTestId("marking")).toContainText("Not quite.");
    await expect(ben.getByTestId("marking")).toContainText("Correct answer: Mitochondria");
    await expect(ben.getByTestId("marking")).toContainText(MCQ.explanation);
    await expectAccessible(ben, "phone, after the end");
    // The final grid stays on the console.
    await expect.poll(() => cells("Amara")).toEqual(["correct", "incorrect", "answered"]);
  });

  test("anonymous with instant feedback: no name asked, marking after each answer", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildQuizDeck(page), {
      mode: "student_paced",
      instant_feedback: true,
    });
    await page.goto(`/app/sessions/${session.id}/console`);

    // The QR code link goes straight in. No name is asked for at any point.
    const device = await phone(browser);
    let sawNameField = false;
    device.on("framenavigated", () => {
      void device
        .getByLabel("Your name")
        .count()
        .then((count) => {
          if (count > 0) sawNameField = true;
        })
        .catch(() => {});
    });
    await device.goto(`/j/${session.join_code}`);
    await expect(device).toHaveURL(new RegExp(`/j/${session.join_code}/live$`));
    expect(sawNameField).toBe(false);
    await device.goto("/join");
    await expect(device.getByLabel("Session code")).toBeVisible();
    await expect(device.getByLabel("Your name")).toHaveCount(0);
    await device.goto(`/j/${session.join_code}/live`);

    await page.getByRole("button", { name: "Start session" }).click();
    await expect(device.getByTestId("paced-progress")).toHaveText("Answered 0 of 3 questions");

    // Before answering, nothing about the key has been sent.
    const before = await pacedText(device, session.id);
    for (const secret of SECRETS) expect(before).not.toContain(secret);

    // The reply to the answer carries the marking for that question only.
    const answered = device.waitForResponse((response) => response.url().endsWith("/responses"));
    await choose(device, "Nucleus");
    const body = (await (await answered).json()) as {
      feedback: { is_correct: boolean; answer_key: { correct_option_ids: string[] } };
    };
    expect(body.feedback.is_correct).toBe(false);
    expect(body.feedback.answer_key.correct_option_ids).toEqual(["a"]);
    await expect(device.getByTestId("marking")).toContainText("Not quite.");
    await expect(device.getByTestId("marking")).toContainText("Correct answer: Mitochondria");
    await expect(device.getByTestId("marking")).toContainText(MCQ.explanation);

    // Having seen the answer, they cannot change theirs.
    await expect(device.getByRole("button", { name: /Change answer|Send answer/ })).toHaveCount(0);
    await expect(device.getByRole("radio", { name: "Mitochondria" })).toBeDisabled();
    const state = (await (await device.request.get(`/api/s/${session.id}/paced`)).json()) as {
      items: { id: string; answer_key: unknown }[];
    };
    const again = await device.request.post(`/api/s/${session.id}/responses`, {
      data: { session_item_id: state.items[0]!.id, payload: { option_ids: ["a"] } },
    });
    expect(again.status()).toBe(409);

    // The unanswered question's key has still not been sent.
    expect(state.items[0]!.answer_key).not.toBeNull();
    expect(state.items[1]!.answer_key).toBeNull();
    expect(JSON.stringify(state)).not.toContain(QUIZ.secondExplanation);

    // Anonymous: the grid has a number, not a name, and no name is on record.
    const row = page.getByTestId("progress-grid").locator('tr[data-participant="Participant 1"]');
    await expect(row.locator("td[data-cell]").first()).toHaveAttribute("data-cell", "incorrect");
    const progress = (await (
      await page.request.get(`/api/sessions/${session.id}/progress`)
    ).json()) as { participants: { name: string | null }[] };
    expect(progress.participants).toEqual([expect.objectContaining({ name: null })]);
  });

  test("the session options go through the plan check and validation", async ({
    page,
    request,
  }) => {
    await signInAsNewPresenter(page, request);
    const deckId = await buildQuizDeck(page);
    const bad = await page.request.post(`/api/decks/${deckId}/sessions`, {
      data: { mode: "free_for_all" },
    });
    expect(bad.status()).toBe(400);
    const outsider = await request.post(`/api/decks/${deckId}/sessions`, {
      data: { mode: "student_paced" },
    });
    expect(outsider.status()).toBe(401);
  });
});
