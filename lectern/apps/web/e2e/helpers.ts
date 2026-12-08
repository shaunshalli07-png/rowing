import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import sharp from "sharp";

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

export const MCQ = {
  prompt: "Which organelle makes ATP?",
  options: [
    { id: "a", text: "Mitochondria" },
    { id: "b", text: "Nucleus" },
    { id: "c", text: "Ribosome" },
  ],
  explanation: "Mitochondria carry out respiration.",
};

async function ok<T>(response: import("@playwright/test").APIResponse): Promise<T> {
  if (!response.ok()) {
    throw new Error(`${response.url()} answered ${response.status()}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

// Builds a deck through the API as the signed in presenter:
// slide, slide, multiple choice, slide. Returns the deck id.
export async function buildDeck(page: Page, slide: (label: string) => Promise<Buffer>) {
  const api = page.request;
  const { deck } = await ok<{ deck: { id: string } }>(
    await api.post("/api/decks", { data: { title: "Cell biology" } }),
  );

  const addSlide = async (label: string, position: number) =>
    ok(
      await api.post(`/api/decks/${deck.id}/slides`, {
        multipart: {
          position: String(position),
          file: { name: `${label}.png`, mimeType: "image/png", buffer: await slide(label) },
        },
      }),
    );

  await addSlide("Slide one", 0);
  await addSlide("Slide two", 1);
  await ok(
    await api.post(`/api/decks/${deck.id}/items`, {
      data: {
        type: "mcq",
        position: 2,
        content: { prompt: MCQ.prompt, options: MCQ.options },
        answer_key: { correct_option_ids: ["a"], explanation: MCQ.explanation },
        settings: { allow_change: true },
      },
    }),
  );
  await addSlide("Slide four", 3);

  // Alt text identifies each slide on the participant screens.
  const { items } = await ok<{ items: { id: string; type: string }[] }>(
    await api.get(`/api/decks/${deck.id}/items`),
  );
  const labels = ["Slide one", "Slide two", "", "Slide four"];
  for (const [index, item] of items.entries()) {
    if (item.type !== "slide") continue;
    await ok(await api.patch(`/api/items/${item.id}`, { data: { extracted_text: labels[index] } }));
  }
  return deck.id;
}

export type SessionOptions = {
  mode?: "presenter_paced" | "student_paced";
  identity_mode?: "anonymous" | "named";
  instant_feedback?: boolean;
};

export async function createSession(page: Page, deckId: string, options: SessionOptions = {}) {
  const { session } = await ok<{ session: { id: string; join_code: string } }>(
    await page.request.post(`/api/decks/${deckId}/sessions`, { data: options }),
  );
  return session;
}

type PresenterStateReply = { stale: boolean; state: { v: number; position: number } };

// Sends one presenter action with the current version. Returns the new state.
export async function presenterAction(
  page: Page,
  sessionId: string,
  action: string,
  expectedVersion?: number,
) {
  const version =
    expectedVersion ??
    (await ok<{ v: number }>(await page.request.get(`/api/sessions/${sessionId}/presenter-state`)))
      .v;
  const response = await page.request.post(`/api/sessions/${sessionId}/actions`, {
    data: { action, expected_version: version },
  });
  return ok<PresenterStateReply>(response);
}

// A 16:9 slide image with its label drawn on it.
export const slideImage = (label: string) =>
  sharp({ create: { width: 640, height: 360, channels: 3, background: "#1e3a8a" } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><text x="40" y="190" font-size="56" fill="#fff" font-family="sans-serif">${label}</text></svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();

// A deck with one question of every type, built through the API.
export async function buildQuestionDeck(page: Page) {
  const api = page.request;
  const { deck } = await ok<{ deck: { id: string } }>(
    await api.post("/api/decks", { data: { title: "Every question type" } }),
  );
  const questions = [
    {
      type: "multi",
      content: {
        prompt: "Which of these are organelles?",
        options: [
          { id: "a", text: "Mitochondria" },
          { id: "b", text: "Nucleus" },
          { id: "c", text: "Glucose" },
        ],
      },
      answer_key: { correct_option_ids: ["a", "b"], explanation: "Glucose is a sugar." },
      settings: { allow_change: true },
    },
    {
      type: "rating",
      content: {
        prompt: "How confident are you?",
        min: 1,
        max: 5,
        min_label: "Lost",
        max_label: "Certain",
      },
      answer_key: null,
      settings: { allow_change: false },
    },
    {
      type: "word_cloud",
      content: { prompt: "One word for this lecture" },
      answer_key: null,
      settings: { allow_change: true, max_entries: 2, profanity_filter: true },
    },
    {
      type: "free_text",
      content: { prompt: "What is still unclear?" },
      answer_key: null,
      settings: { allow_change: true },
    },
    {
      type: "mcq",
      content: { prompt: MCQ.prompt, options: MCQ.options },
      answer_key: { correct_option_ids: ["a"], explanation: MCQ.explanation },
      settings: { allow_change: true },
    },
  ];
  for (const [position, question] of questions.entries()) {
    await ok(await api.post(`/api/decks/${deck.id}/items`, { data: { ...question, position } }));
  }
  return deck.id;
}

export const QUIZ = {
  second: "Which base pairs with adenine in DNA?",
  third: "What is one thing you want to go over again?",
  secondExplanation: "Adenine pairs with thymine.",
};

// A three question quiz for student-paced sessions: two marked multiple
// choice questions (correct answers "Mitochondria" and "Thymine") and one
// free text question. Returns the deck id.
export async function buildQuizDeck(page: Page) {
  const api = page.request;
  const { deck } = await ok<{ deck: { id: string } }>(
    await api.post("/api/decks", { data: { title: "Revision quiz" } }),
  );
  const add = (position: number, data: Record<string, unknown>) =>
    api.post(`/api/decks/${deck.id}/items`, { data: { position, ...data } }).then(ok);
  await add(0, {
    type: "mcq",
    content: { prompt: MCQ.prompt, options: MCQ.options },
    answer_key: { correct_option_ids: ["a"], explanation: MCQ.explanation },
  });
  await add(1, {
    type: "mcq",
    content: {
      prompt: QUIZ.second,
      options: [
        { id: "a", text: "Cytosine" },
        { id: "b", text: "Thymine" },
      ],
    },
    answer_key: { correct_option_ids: ["b"], explanation: QUIZ.secondExplanation },
  });
  await add(2, { type: "free_text", content: { prompt: QUIZ.third } });
  return deck.id;
}
