import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { signInAsNewPresenter } from "./helpers";

async function slideImage(name: string, colour: string, format: "png" | "jpeg" | "webp") {
  const image = sharp({ create: { width: 1280, height: 720, channels: 3, background: colour } });
  const buffer = await image[format]().toBuffer();
  return { name, mimeType: `image/${format}`, buffer };
}

const strip = (page: Page) => page.getByRole("navigation", { name: "Deck items" });
const entries = (page: Page) => strip(page).locator("[data-item-id]");
const order = (page: Page) =>
  entries(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-item-id")));
const saveStatus = (page: Page) => page.locator("[data-save-status]");
const saved = (page: Page) => expect(saveStatus(page)).toHaveText("Saved", { timeout: 15_000 });

async function addQuestion(page: Page, type: string, prompt: string): Promise<void> {
  const before = await entries(page).count();
  await strip(page).getByRole("button", { name: "Add item", exact: true }).click();
  await strip(page).getByRole("button", { name: type, exact: true }).click();
  await expect(entries(page)).toHaveCount(before + 1);
  // The new question is selected, so the properties panel is showing it.
  await expect(page.getByRole("heading", { level: 2, name: type })).toBeVisible();
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue("Untitled question");
  await page.getByLabel("Question", { exact: true }).fill(prompt);
  await expect(entries(page).last()).toContainText(prompt);
}

async function dragTo(source: Locator, target: Locator): Promise<void> {
  await source.dragTo(target);
}

test.describe.configure({ mode: "serial" });

test("a deck with 3 slides and every question type is built, reordered and reloaded", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  await signInAsNewPresenter(page, request);

  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);
  await expect(page.getByText("This deck is empty")).toBeVisible();

  // Rename, autosaved.
  await page.getByLabel("Deck title").fill("Cell biology");
  await saved(page);

  // Three image slides in one upload: PNG, JPEG and WebP.
  await strip(page).getByRole("button", { name: "Add item", exact: true }).click();
  await strip(page)
    .locator('input[type="file"]')
    .setInputFiles([
      await slideImage("one.png", "#b91c1c", "png"),
      await slideImage("two.jpg", "#15803d", "jpeg"),
      await slideImage("three.webp", "#1d4ed8", "webp"),
    ]);
  await expect(entries(page)).toHaveCount(3);
  await expect(strip(page).getByText("Uploading")).toHaveCount(0, { timeout: 20_000 });
  await expect(strip(page).locator("img")).toHaveCount(3);
  await saved(page);

  // The first slide is selected and previewed as an image with alt text.
  const preview = page.getByRole("region", { name: "Preview" });
  await expect(preview.getByRole("img", { name: "Slide 1" })).toBeVisible();
  await page.getByLabel("Alt text").fill("A red title slide");
  await page.getByLabel("Speaker notes").fill("Welcome everyone.");
  await expect(preview.getByRole("img", { name: "A red title slide" })).toBeVisible();
  await saved(page);

  // One of each question type.
  await addQuestion(page, "Multiple choice", "Which organelle makes ATP?");
  await page.getByLabel("Option 1", { exact: true }).fill("Mitochondria");
  await page.getByLabel("Option 2", { exact: true }).fill("Nucleus");
  await page.getByRole("button", { name: "Add option" }).click();
  await page.getByLabel("Option 3", { exact: true }).fill("Ribosome");
  await page.getByLabel("Option 1 is correct").check();
  await page.getByLabel("Explanation").fill("Mitochondria carry out respiration.");
  await expect(preview.getByText("Mitochondria", { exact: true })).toBeVisible();
  await saved(page);

  await addQuestion(page, "Multiple select", "Which are nucleic acids?");
  await page.getByLabel("Option 1", { exact: true }).fill("DNA");
  await page.getByLabel("Option 2", { exact: true }).fill("RNA");
  await page.getByLabel("Option 1 is correct").check();
  await page.getByLabel("Option 2 is correct").check();
  await saved(page);

  await addQuestion(page, "Word cloud", "One word for today");
  await page.getByLabel("Entries per participant").selectOption("5");
  await page.getByLabel("Filter out profanity").check();
  await saved(page);

  await addQuestion(page, "Free text", "What is still unclear?");
  await saved(page);

  await addQuestion(page, "Rating", "How confident are you?");
  await page.getByLabel("Scale").selectOption("10");
  await page.getByLabel("Label for 1", { exact: true }).fill("Lost");
  await page.getByLabel("Label for 10").fill("Certain");
  await expect(preview.getByText("Certain")).toBeVisible();
  await saved(page);

  await expect(entries(page)).toHaveCount(8);
  const built = await order(page);

  // Reorder with the buttons: the rating question (8th) moves up two places.
  await page.getByRole("button", { name: "Move item 8 up" }).click();
  await page.getByRole("button", { name: "Move item 7 up" }).click();
  // Reorder by dragging: the first slide is dropped on the third.
  await dragTo(entries(page).nth(0), entries(page).nth(2));
  await saved(page);

  const [s1, s2, s3, mcq, multi, cloud, free, rating] = built;
  const expected = [s2, s3, s1, mcq, multi, rating, cloud, free];
  expect(await order(page)).toEqual(expected);

  // Reload: order and every field survive.
  await page.reload();
  await expect(page.getByLabel("Deck title")).toHaveValue("Cell biology");
  await expect(entries(page)).toHaveCount(8);
  expect(await order(page)).toEqual(expected);

  await entries(page).nth(2).getByRole("button").first().click();
  await expect(page.getByLabel("Alt text")).toHaveValue("A red title slide");
  await expect(page.getByLabel("Speaker notes")).toHaveValue("Welcome everyone.");

  await entries(page).nth(3).getByRole("button").first().click();
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
    "Which organelle makes ATP?",
  );
  await expect(page.getByLabel("Option 3", { exact: true })).toHaveValue("Ribosome");
  await expect(page.getByLabel("Option 1 is correct")).toBeChecked();
  await expect(page.getByLabel("Option 2 is correct")).not.toBeChecked();
  await expect(page.getByLabel("Explanation")).toHaveValue("Mitochondria carry out respiration.");

  await entries(page).nth(4).getByRole("button").first().click();
  await expect(page.getByLabel("Option 1 is correct")).toBeChecked();
  await expect(page.getByLabel("Option 2 is correct")).toBeChecked();

  await entries(page).nth(5).getByRole("button").first().click();
  await expect(page.getByLabel("Scale")).toHaveValue("10");
  await expect(page.getByLabel("Label for 10")).toHaveValue("Certain");

  await entries(page).nth(6).getByRole("button").first().click();
  await expect(page.getByLabel("Entries per participant")).toHaveValue("5");
  await expect(page.getByLabel("Filter out profanity")).toBeChecked();

  // Insert between two items: a question placed second.
  await strip(page).getByRole("button", { name: "Add an item at position 2" }).click();
  await strip(page).getByRole("button", { name: "Free text", exact: true }).click();
  await expect(entries(page)).toHaveCount(9);
  await saved(page);
  const withInsert = await order(page);
  expect(withInsert[0]).toBe(s2);
  expect(withInsert.slice(2)).toEqual(expected.slice(1));

  // Delete it again.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete this question" }).click();
  await expect(entries(page)).toHaveCount(8);
  await saved(page);
  await page.reload();
  await expect(entries(page)).toHaveCount(8);
  expect(await order(page)).toEqual(expected);

  // The deck list shows the counts, and the deck can be archived.
  await page.getByRole("link", { name: "All decks" }).click();
  await expect(page.getByText("3 slides, 5 questions")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Archive Cell biology" }).click();
  await expect(page.getByText("No decks yet")).toBeVisible();
});

test("an invalid question shows why and is not saved", async ({ page, request }) => {
  await signInAsNewPresenter(page, request);
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);
  const deckId = page.url().split("/").pop() as string;

  await addQuestion(page, "Multiple choice", "Pick one");
  await saved(page);

  // Down to one option.
  await page.getByRole("button", { name: "Remove option 2" }).click();
  await expect(page.getByText("Add at least 2 options.")).toBeVisible();
  await expect(saveStatus(page)).toHaveText("Not saved. Fix the problems shown.");
  await expect(entries(page).first()).toContainText("Not saved");

  // The server still holds the last valid version.
  const stored = await page.request.get(`/api/decks/${deckId}/items`);
  const { items } = (await stored.json()) as {
    items: { id: string; content: { options: unknown[] } }[];
  };
  expect(items[0]?.content.options).toHaveLength(2);

  // An empty question and an empty option are also explained.
  await page.getByLabel("Question", { exact: true }).fill("");
  await expect(page.getByText("Enter a question.")).toBeVisible();
  await page.getByRole("button", { name: "Add option" }).click();
  await expect(page.getByText("Option text cannot be empty.")).toBeVisible();

  // Fixing the problems saves again.
  await page.getByLabel("Question", { exact: true }).fill("Pick one");
  await page.getByLabel("Option 2", { exact: true }).fill("Second");
  await saved(page);
  await expect(page.getByText("Add at least 2 options.")).toHaveCount(0);

  // The API refuses invalid items too, whatever the client does.
  const itemId = items[0]?.id;
  const direct = await page.request.patch(`/api/items/${itemId}`, {
    data: { content: { prompt: "One option", options: [{ id: "a", text: "Only" }] } },
  });
  expect(direct.status()).toBe(422);
  const body = (await direct.json()) as { error: { code: string; issues: { message: string }[] } };
  expect(body.error.code).toBe("invalid_item");
  expect(body.error.issues[0]?.message).toBe("Add at least 2 options.");
});

test("uploads that are not images are refused with a clear message", async ({ page, request }) => {
  await signInAsNewPresenter(page, request);
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);

  await strip(page).getByRole("button", { name: "Add item", exact: true }).click();
  await strip(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "holiday.png",
      mimeType: "image/png",
      buffer: Buffer.from("%PDF-1.7 this is not a picture"),
    });
  await expect(
    page.getByText("holiday.png: That file is not a PNG, JPEG or WebP image."),
  ).toBeVisible();
  await expect(entries(page)).toHaveCount(0);
});

test("the presenter API is closed to signed out callers and other presenters", async ({
  page,
  request,
  browser,
}) => {
  await signInAsNewPresenter(page, request);
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);
  const deckId = page.url().split("/").pop() as string;

  // Signed out.
  expect((await request.post("/api/decks", { data: {} })).status()).toBe(401);
  expect((await request.get(`/api/decks/${deckId}/items`)).status()).toBe(401);

  // Signed in as someone else.
  const context = await browser.newContext();
  const other = await context.newPage();
  await signInAsNewPresenter(other, context.request);
  expect((await other.request.get(`/api/decks/${deckId}/items`)).status()).toBe(404);
  expect(
    (await other.request.patch(`/api/decks/${deckId}`, { data: { title: "Mine" } })).status(),
  ).toBe(404);
  const add = await other.request.post(`/api/decks/${deckId}/items`, {
    data: { type: "free_text", position: 0 },
  });
  expect(add.status()).toBe(404);
  await other.goto(`/app/decks/${deckId}`);
  await expect(other.getByRole("heading", { name: "Deck not found" })).toBeVisible();
  await context.close();

  // A request from another site is refused even with a valid session.
  const crossSite = await page.request.post("/api/decks", {
    data: {},
    headers: { origin: "https://evil.example" },
  });
  expect(crossSite.status()).toBe(403);
});

test("a change the server refuses is rolled back and explained", async ({ page, request }) => {
  await signInAsNewPresenter(page, request);
  await page.getByRole("button", { name: "New deck" }).click();
  await expect(page).toHaveURL(/\/app\/decks\/[0-9a-f-]{36}$/);

  await addQuestion(page, "Free text", "First question");
  await saved(page);
  await addQuestion(page, "Free text", "Second question");
  await saved(page);
  const before = await order(page);

  // A failed field save restores the last saved text.
  await page.route("**/api/items/*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "server_error", message: "Something went wrong." },
          }),
        })
      : route.continue(),
  );
  await page.getByLabel("Question", { exact: true }).fill("This will not stick");
  await expect(page.getByText("Something went wrong. Your last change was undone.")).toBeVisible();
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue("Second question");
  await saved(page);
  await page.unroute("**/api/items/*");
  await page.getByRole("button", { name: "Dismiss" }).click();

  // A failed reorder puts the list back as the server has it.
  await page.route("**/api/decks/*/reorder", (route) => route.abort());
  await page.getByRole("button", { name: "Move item 2 up" }).click();
  await expect(page.getByText("Could not reach the server. Check your connection.")).toBeVisible();
  await expect.poll(() => order(page)).toEqual(before);
  await page.unroute("**/api/decks/*/reorder");

  // And it works again afterwards.
  await page.getByRole("button", { name: "Move item 2 up" }).click();
  await saved(page);
  await page.reload();
  await expect(entries(page)).toHaveCount(2);
  expect(await order(page)).toEqual([before[1], before[0]]);
});
