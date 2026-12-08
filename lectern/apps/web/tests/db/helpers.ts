import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@lectern/shared";

export type Client = SupabaseClient<Database>;

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Run pnpm db:start and pnpm env:local first.`);
  }
  return value;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function adminClient(): Client {
  return createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("SUPABASE_SECRET_KEY"),
    noSession,
  );
}

// What a participant's browser holds: the publishable key and no session.
export function publishableClient(): Client {
  return createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    noSession,
  );
}

export type TestUser = { id: string; email: string; client: Client; workspaceId: string };

export async function createTestUser(admin: Client, label: string): Promise<TestUser> {
  const email = `${label}-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const id = created.data.user.id;

  const client = publishableClient();
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;

  const membership = await admin
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", id)
    .single();
  if (membership.error) throw membership.error;

  return { id, email, client, workspaceId: membership.data.workspace_id };
}

export async function removeTestUser(admin: Client, user: TestUser): Promise<void> {
  await admin.from("workspaces").delete().eq("id", user.workspaceId);
  await admin.auth.admin.deleteUser(user.id);
}

export type SeededRows = {
  deckId: string;
  itemId: string;
  jobId: string;
  sessionId: string;
  sessionItemId: string;
  participantId: string;
  responseId: string;
  usageEventId: string;
};

function one<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error || result.data === null || result.data === undefined) {
    throw new Error(`Seeding failed: ${result.error?.message ?? "no row returned"}`);
  }
  return result.data;
}

// One row in every workspace owned table, written with the secret key.
export async function seedWorkspace(admin: Client, user: TestUser): Promise<SeededRows> {
  const workspace_id = user.workspaceId;
  const deck = one(
    await admin
      .from("decks")
      .insert({ workspace_id, title: `Deck of ${user.email}`, created_by: user.id })
      .select("id")
      .single(),
  );
  const question = {
    type: "mcq",
    content: {
      prompt: "2 + 2?",
      options: [
        { id: "a", text: "4" },
        { id: "b", text: "5" },
      ],
    },
    answer_key: { correct_option_ids: ["a"] },
  };
  const item = one(
    await admin
      .from("items")
      .insert({ deck_id: deck.id, position: 0, ...question })
      .select("id")
      .single(),
  );
  const job = one(
    await admin
      .from("conversion_jobs")
      .insert({ deck_id: deck.id, workspace_id, original_path: `${workspace_id}/slides.pdf` })
      .select("id")
      .single(),
  );
  const join_code = String(100000 + Math.floor(Math.random() * 900000));
  const session = one(
    await admin
      .from("sessions")
      .insert({ workspace_id, deck_id: deck.id, join_code, status: "ended", title: "Seeded" })
      .select("id")
      .single(),
  );
  const sessionItem = one(
    await admin
      .from("session_items")
      .insert({ session_id: session.id, position: 0, status: "open", ...question })
      .select("id")
      .single(),
  );
  const participant = one(
    await admin.from("participants").insert({ session_id: session.id }).select("id").single(),
  );
  const response = one(
    await admin
      .from("responses")
      .insert({
        session_id: session.id,
        session_item_id: sessionItem.id,
        participant_id: participant.id,
        payload: { option_ids: ["a"] },
        is_correct: true,
      })
      .select("id")
      .single(),
  );
  one(
    await admin
      .from("confusion_flags")
      .insert({ session_item_id: sessionItem.id, participant_id: participant.id })
      .select("session_item_id")
      .single(),
  );
  const usageEvent = one(
    await admin
      .from("usage_events")
      .insert({ workspace_id, kind: "session_started" })
      .select("id")
      .single(),
  );

  return {
    deckId: deck.id,
    itemId: item.id,
    jobId: job.id,
    sessionId: session.id,
    sessionItemId: sessionItem.id,
    participantId: participant.id,
    responseId: response.id,
    usageEventId: usageEvent.id,
  };
}
