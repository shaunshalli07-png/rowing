import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { newEmail, requestLink, signInAsNewPresenter, signInLink } from "./helpers";

// Slide import through the real conversion worker, which Playwright starts.

const fixture = (name: string, as = name) => ({
  name: as,
  mimeType: "application/octet-stream",
  buffer: readFileSync(join(__dirname, "../../worker/fixtures", name)),
});

const strip = (page: Page) => page.getByRole("navigation", { name: "Deck items" });
const entries = (page: Page) => strip(page).locator("[data-item-id]");
const slides = (page: Page) => strip(page).locator("[data-item-id]:not([data-pending]) img");
const placeholders = (page: Page) => strip(page).locator("[data-pending]");
const saved = (page: Page) =>
  expect(page.locator("[data-save-status]")).toHaveText("Saved", { timeout: 15_000 });

async function newDeck(page: Page): Promise<string> {
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

async function addQuestionByApi(page: Page, deckId: string, position: number, prompt: string) {
  const response = await page.request.post(`/api/decks/${deckId}/items`, {
    data: {
      type: "mcq",
      position,
      content: {
        prompt,
        options: [
          { id: "a", text: "Yes" },
          { id: "b", text: "No" },
        ],
      },
      answer_key: null,
      settings: {},
    },
  });
  expect(response.status()).toBe(201);
}

// Chooses files in the upload menu at a position in the strip.
async function uploadAt(page: Page, slot: "first" | number, files: ReturnType<typeof fixture>[]) {
  const button =
    slot === "first"
      ? strip(page).getByRole("button", { name: "Add item", exact: true })
      : strip(page).getByRole("button", { name: `Add an item at position ${slot}`, exact: true });
  await button.click();
  await strip(page).locator('input[type="file"]').setInputFiles(files);
}

const labels = (page: Page) =>
  entries(page).evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));

test.describe("slide import", () => {
  // The editor is laid out the same way at both sizes for this flow.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "runs once");

  test("a PowerPoint file uploaded into the middle of a deck becomes slides with notes", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signInAsNewPresenter(page, request);
    const deckId = await newDeck(page);
    await addQuestionByApi(page, deckId, 0, "Question before");
    await addQuestionByApi(page, deckId, 1, "Question after");
    await page.reload();
    await expect(entries(page)).toHaveCount(2);

    // Upload between the two questions.
    await uploadAt(page, 2, [fixture("with-notes.pptx")]);
    await expect(placeholders(page)).toHaveCount(1);
    await expect(placeholders(page)).toContainText("with-notes.pptx");
    // Said once, when a presentation is first uploaded.
    await expect(page.getByTestId("upload-notice")).toContainText(
      "Animations and transitions are not kept",
    );
    await page.getByRole("button", { name: "Got it" }).click();

    // The placeholder gives way to four slides, between the questions.
    await expect(slides(page)).toHaveCount(4, { timeout: 60_000 });
    await expect(placeholders(page)).toHaveCount(0);
    await expect(entries(page)).toHaveCount(6);
    const order = await labels(page);
    expect(order[0]).toContain("Question before");
    expect(order[5]).toContain("Question after");

    // Extracted text is the alt text, and can be edited. Notes came across.
    await entries(page).nth(1).getByRole("button").first().click();
    await expect(page.getByLabel("Alt text")).toHaveValue("Cell structure Alpha content");
    await expect(page.getByLabel("Speaker notes")).toHaveValue("Notes for alpha.\nSecond line.");
    const preview = page.getByRole("region", { name: "Preview" });
    await expect(preview.getByRole("img", { name: "Cell structure Alpha content" })).toBeVisible();

    await entries(page).nth(2).getByRole("button").first().click();
    await expect(page.getByLabel("Alt text")).toHaveValue("Membranes Bravo content");
    await expect(page.getByLabel("Speaker notes")).toHaveValue("");
    await entries(page).nth(4).getByRole("button").first().click();
    await expect(page.getByLabel("Speaker notes")).toHaveValue("Notes for delta.");

    await page.getByLabel("Alt text").fill("Summary of the lecture");
    await saved(page);
    await page.reload();
    await expect(slides(page)).toHaveCount(4);
    await entries(page).nth(4).getByRole("button").first().click();
    await expect(page.getByLabel("Alt text")).toHaveValue("Summary of the lecture");

    // A second presentation does not repeat the notice.
    await uploadAt(page, 1, [fixture("hidden-slide.pptx")]);
    await expect(slides(page)).toHaveCount(7, { timeout: 60_000 });
    await expect(page.getByTestId("upload-notice")).toHaveCount(0);
    // The hidden slide was left out: three slides, in front of everything.
    const after = await labels(page);
    expect(after[0]).toContain("Visible one Alpha content");
    expect(after[1]).toContain("Visible three Charlie content");
    expect(after[2]).toContain("Visible four Delta content");
    expect(after[3]).toContain("Question before");
    expect(after[8]).toContain("Question after");

    // On the console the presenter sees the notes for the slide on screen.
    await saved(page);
    await page.getByRole("button", { name: "Present", exact: true }).click();
    await expect(page).toHaveURL(/\/console$/);
    await page.getByRole("button", { name: "Start session" }).click();
    const notes = page.getByRole("region", { name: "Speaker notes" });
    await expect(notes).toContainText("Notes for alpha.");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(notes).toContainText("Notes for charlie.");
  });

  test("a PDF converts, and its placeholder survives a reload", async ({ page, request }) => {
    test.setTimeout(120_000);
    await signInAsNewPresenter(page, request);
    await newDeck(page);

    await uploadAt(page, "first", [fixture("fifty-slides.pptx")]);
    await expect(placeholders(page)).toContainText(/(Waiting to convert|Converting) fifty-slides/, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(placeholders(page)).toContainText("fifty-slides.pptx");
    await expect(slides(page)).toHaveCount(50, { timeout: 90_000 });
    await expect(placeholders(page)).toHaveCount(0);

    // A PDF in front of them. No notice for a PDF: it has no animations.
    await uploadAt(page, 1, [fixture("ten-pages.pdf")]);
    await expect(slides(page)).toHaveCount(60, { timeout: 60_000 });
    const order = await labels(page);
    expect(order[0]).toContain("Page 1 Text on page 1");
    expect(order[9]).toContain("Page 10 Text on page 10");
    expect(order[10]).toContain("Slide 1 Body text for slide 1");
    expect(order[59]).toContain("Slide 50 Body text for slide 50");
  });

  test("damaged, mislabelled and unsupported files fail with a message that helps", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signInAsNewPresenter(page, request);
    await newDeck(page);
    const alert = page.getByRole("alert").filter({ hasText: ":" });
    const dismiss = () => page.getByRole("button", { name: "Dismiss" }).click();

    // Refused in the browser, before anything is uploaded.
    await uploadAt(page, "first", [fixture("ten-pages.pdf", "talk.key")]);
    await expect(alert).toContainText("talk.key: Keynote files are not supported.");
    await expect(alert).toContainText("Export To, PDF");
    await dismiss();
    await uploadAt(page, "first", [fixture("ten-pages.pdf", "notes.docx")]);
    await expect(alert).toContainText("notes.docx: Upload a PDF, PowerPoint");
    await dismiss();
    await expect(entries(page)).toHaveCount(0);

    // Uploaded, then failed by the worker.
    await uploadAt(page, "first", [fixture("corrupt.pptx")]);
    await expect(alert).toContainText("corrupt.pptx: We could not open this file.", {
      timeout: 60_000,
    });
    await expect(alert).toContainText("Try exporting it to PDF");
    await dismiss();

    await uploadAt(page, "first", [fixture("wrong-extension.pdf")]);
    await expect(alert).toContainText("wrong-extension.pdf: This file is not a real PDF file.", {
      timeout: 60_000,
    });
    await dismiss();

    await uploadAt(page, "first", [fixture("wrong-extension.pptx")]);
    await expect(alert).toContainText("This file is not a real PowerPoint file.", {
      timeout: 60_000,
    });

    // Nothing was added, and the deck is still usable.
    await expect(entries(page)).toHaveCount(0);
    await page.reload();
    await expect(entries(page)).toHaveCount(0);
    await expect(page.getByText("This deck is empty")).toBeVisible();
  });

  test("the upload and conversion API is closed to others and checks what it is given", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const deckId = await newDeck(page);
    const api = page.request;
    const code = async (response: Awaited<ReturnType<typeof api.post>>) =>
      ((await response.json()) as { error: { code: string } }).error.code;

    // Asking for an upload URL.
    const upload = await api.post(`/api/decks/${deckId}/uploads`, {
      data: { filename: "Week 1.pdf", size_bytes: 19_245 },
    });
    expect(upload.status()).toBe(201);
    const { path, signed_url } = (await upload.json()) as { path: string; signed_url: string };
    // The path is ours: no part of the file name is in it.
    expect(path).toMatch(new RegExp(`^[0-9a-f-]{36}/${deckId}/uploads/[0-9a-f-]{36}\\.pdf$`));

    for (const [data, status, error] of [
      [{ filename: "talk.key", size_bytes: 10 }, 415, "keynote_not_supported"],
      [{ filename: "virus.exe", size_bytes: 10 }, 415, "unsupported_file"],
      [{ filename: "big.pdf", size_bytes: 61 * 1024 * 1024 }, 413, "file_too_large"],
      [{ filename: "empty.pdf", size_bytes: 0 }, 415, "empty_file"],
    ] as const) {
      const refused = await api.post(`/api/decks/${deckId}/uploads`, { data });
      expect(refused.status(), data.filename).toBe(status);
      expect(await code(refused), data.filename).toBe(error);
    }

    // A job cannot be made before the file is there.
    const job = (data: object) => api.post(`/api/decks/${deckId}/conversions`, { data });
    const early = await job({ path, original_name: "Week 1.pdf", insert_at_position: 0 });
    expect(early.status()).toBe(409);
    expect(await code(early)).toBe("upload_missing");

    // Nor for a path the server did not issue for this deck.
    for (const bad of [
      "../../etc/passwd",
      path.replace(deckId, "11111111-1111-4111-8111-111111111111"),
      path.replace("/uploads/", "/"),
      `${path}/../x.pdf`,
    ]) {
      const refused = await job({ path: bad, original_name: "x.pdf", insert_at_position: 0 });
      expect(refused.status(), bad).toBe(400);
    }
    // Nor with a name of another kind than the upload.
    expect((await job({ path, original_name: "x.pptx", insert_at_position: 0 })).status()).toBe(
      400,
    );

    // Upload, then queue. The signed URL takes the file with no other credentials.
    const put = await request.put(signed_url, {
      data: fixture("ten-pages.pdf").buffer,
      headers: { "Content-Type": "application/pdf" },
    });
    expect(put.ok()).toBe(true);
    const queued = await job({ path, original_name: "Week 1.pdf", insert_at_position: 0 });
    expect(queued.status()).toBe(201);
    const { job: created } = (await queued.json()) as { job: { id: string; status: string } };
    expect(created.status).toBe("queued");
    // The same upload cannot be queued twice.
    const again = await job({ path, original_name: "Week 1.pdf", insert_at_position: 0 });
    expect(await code(again)).toBe("already_queued");

    await expect
      .poll(
        async () =>
          (
            (await (await api.get(`/api/conversions/${created.id}`)).json()) as {
              job: { status: string; page_count: number | null };
            }
          ).job,
        { timeout: 60_000 },
      )
      .toMatchObject({ status: "done", page_count: 10 });

    // Signed out, and another presenter.
    expect((await request.get(`/api/conversions/${created.id}`)).status()).toBe(401);
    expect((await request.post(`/api/decks/${deckId}/uploads`, { data: {} })).status()).toBe(401);

    const context = await browser.newContext();
    const other = await context.newPage();
    const email = newEmail();
    await requestLink(other, email);
    await other.goto(await signInLink(context.request, email));
    await other.getByRole("button", { name: "Continue to Lectern" }).click();
    await expect(other).toHaveURL(/\/app$/);
    expect((await other.request.get(`/api/conversions/${created.id}`)).status()).toBe(404);
    const theirUpload = await other.request.post(`/api/decks/${deckId}/uploads`, {
      data: { filename: "x.pdf", size_bytes: 10 },
    });
    expect(theirUpload.status()).toBe(404);
    const theirJob = await other.request.post(`/api/decks/${deckId}/conversions`, {
      data: { path, original_name: "x.pdf", insert_at_position: 0 },
    });
    expect(theirJob.status()).toBe(404);
    await context.close();
  });
});
