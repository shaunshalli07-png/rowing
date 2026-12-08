import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  publishableClient,
  removeTestUser,
  type Client,
  type TestUser,
} from "./helpers";

const admin = adminClient();
let userA: TestUser;
let userB: TestUser;

async function newDeck(user: TestUser): Promise<string> {
  const { data, error } = await user.client
    .from("decks")
    .insert({ workspace_id: user.workspaceId, title: "Ordering" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function insert(client: Client, deckId: string, position: number, prompt: string) {
  return client.rpc("deck_insert_item", {
    p_deck_id: deckId,
    p_position: position,
    p_type: "free_text",
    p_content: { prompt },
  });
}

// Prompts in position order, and a check that positions are dense 0..n-1.
async function order(deckId: string): Promise<string[]> {
  const { data, error } = await admin
    .from("items")
    .select("position, content")
    .eq("deck_id", deckId)
    .order("position");
  if (error) throw error;
  expect(data.map((row) => row.position)).toEqual(data.map((_, index) => index));
  return data.map((row) => (row.content as { prompt: string }).prompt);
}

async function idsInOrder(deckId: string): Promise<string[]> {
  const { data } = await admin.from("items").select("id").eq("deck_id", deckId).order("position");
  return (data ?? []).map((row) => row.id);
}

beforeAll(async () => {
  userA = await createTestUser(admin, "edit-a");
  userB = await createTestUser(admin, "edit-b");
});

afterAll(async () => {
  await removeTestUser(admin, userA);
  await removeTestUser(admin, userB);
});

describe("deck_insert_item", () => {
  it("appends, inserts in the middle and at the start, keeping positions dense", async () => {
    const deckId = await newDeck(userA);
    await insert(userA.client, deckId, 0, "a");
    await insert(userA.client, deckId, 1, "b");
    await insert(userA.client, deckId, 2, "c");
    expect(await order(deckId)).toEqual(["a", "b", "c"]);

    await insert(userA.client, deckId, 1, "x");
    expect(await order(deckId)).toEqual(["a", "x", "b", "c"]);

    await insert(userA.client, deckId, 0, "y");
    expect(await order(deckId)).toEqual(["y", "a", "x", "b", "c"]);
  });

  it("clamps a position beyond the end", async () => {
    const deckId = await newDeck(userA);
    await insert(userA.client, deckId, 0, "a");
    const result = await insert(userA.client, deckId, 99, "z");
    expect(result.error).toBeNull();
    expect(result.data?.position).toBe(1);
    expect(await order(deckId)).toEqual(["a", "z"]);
  });

  it("keeps positions dense under concurrent inserts at the same position", async () => {
    const deckId = await newDeck(userA);
    await insert(userA.client, deckId, 0, "first");
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => insert(userA.client, deckId, 0, `c${i}`)),
    );
    expect(results.every((result) => result.error === null)).toBe(true);
    const prompts = await order(deckId);
    expect(prompts).toHaveLength(9);
    expect(prompts.at(-1)).toBe("first");
  });

  it("refuses the 301st item", async () => {
    const deckId = await newDeck(userA);
    const rows = Array.from({ length: 300 }, (_, position) => ({
      deck_id: deckId,
      position,
      type: "free_text",
      content: { prompt: `q${position}` },
    }));
    expect((await admin.from("items").insert(rows)).error).toBeNull();

    const result = await insert(userA.client, deckId, 0, "one too many");
    expect(result.error?.message).toContain("deck_full");
    expect((await idsInOrder(deckId)).length).toBe(300);
  });

  it("cannot insert into another presenter's deck", async () => {
    const deckB = await newDeck(userB);
    const result = await insert(userA.client, deckB, 0, "intruder");
    expect(result.error?.message).toContain("deck_not_found");
    expect(await order(deckB)).toEqual([]);
  });
});

describe("deck_delete_item", () => {
  it("removes the item and closes the gap", async () => {
    const deckId = await newDeck(userA);
    for (const [i, prompt] of ["a", "b", "c", "d"].entries()) {
      await insert(userA.client, deckId, i, prompt);
    }
    const ids = await idsInOrder(deckId);

    expect((await userA.client.rpc("deck_delete_item", { p_item_id: ids[1]! })).error).toBeNull();
    expect(await order(deckId)).toEqual(["a", "c", "d"]);

    expect((await userA.client.rpc("deck_delete_item", { p_item_id: ids[0]! })).error).toBeNull();
    expect(await order(deckId)).toEqual(["c", "d"]);

    expect((await userA.client.rpc("deck_delete_item", { p_item_id: ids[3]! })).error).toBeNull();
    expect(await order(deckId)).toEqual(["c"]);
  });

  it("cannot delete another presenter's item", async () => {
    const deckB = await newDeck(userB);
    await insert(userB.client, deckB, 0, "keep me");
    const [itemId] = await idsInOrder(deckB);

    const result = await userA.client.rpc("deck_delete_item", { p_item_id: itemId! });
    expect(result.error?.message).toContain("item_not_found");
    expect(await order(deckB)).toEqual(["keep me"]);
  });
});

describe("deck_reorder_items", () => {
  async function deckOfFour() {
    const deckId = await newDeck(userA);
    for (const [i, prompt] of ["a", "b", "c", "d"].entries()) {
      await insert(userA.client, deckId, i, prompt);
    }
    return { deckId, ids: await idsInOrder(deckId) };
  }

  it("applies a new order in one call", async () => {
    const { deckId, ids } = await deckOfFour();
    const [a, b, c, d] = ids as [string, string, string, string];
    const result = await userA.client.rpc("deck_reorder_items", {
      p_deck_id: deckId,
      p_item_ids: [d, b, a, c],
    });
    expect(result.error).toBeNull();
    expect(await order(deckId)).toEqual(["d", "b", "a", "c"]);
  });

  it("rejects a list that is missing, repeating or inventing ids and changes nothing", async () => {
    const { deckId, ids } = await deckOfFour();
    const [a, b, c, d] = ids as [string, string, string, string];
    const stranger = crypto.randomUUID();
    for (const bad of [[a, b, c], [a, b, c, c], [a, b, c, stranger], [a, b, c, d, stranger], []]) {
      const result = await userA.client.rpc("deck_reorder_items", {
        p_deck_id: deckId,
        p_item_ids: bad,
      });
      expect(result.error?.message).toContain("order_mismatch");
    }
    expect(await order(deckId)).toEqual(["a", "b", "c", "d"]);
  });

  it("rejects ids that belong to another deck", async () => {
    const one = await deckOfFour();
    const two = await deckOfFour();
    const mixed = [...one.ids.slice(0, 3), two.ids[0]!];
    const result = await userA.client.rpc("deck_reorder_items", {
      p_deck_id: one.deckId,
      p_item_ids: mixed,
    });
    expect(result.error?.message).toContain("order_mismatch");
  });

  it("cannot reorder another presenter's deck", async () => {
    const deckB = await newDeck(userB);
    await insert(userB.client, deckB, 0, "one");
    await insert(userB.client, deckB, 1, "two");
    const ids = await idsInOrder(deckB);

    const result = await userA.client.rpc("deck_reorder_items", {
      p_deck_id: deckB,
      p_item_ids: [...ids].reverse(),
    });
    expect(result.error?.message).toContain("deck_not_found");
    expect(await order(deckB)).toEqual(["one", "two"]);
  });

  it("is closed to the publishable key", async () => {
    const { deckId, ids } = await deckOfFour();
    const anon = publishableClient();
    const reorder = await anon.rpc("deck_reorder_items", {
      p_deck_id: deckId,
      p_item_ids: [...ids].reverse(),
    });
    expect(reorder.error).not.toBeNull();
    const remove = await anon.rpc("deck_delete_item", { p_item_id: ids[0]! });
    expect(remove.error).not.toBeNull();
    const add = await insert(anon, deckId, 0, "anon");
    expect(add.error).not.toBeNull();
    expect(await order(deckId)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("slide storage", () => {
  // A minimal valid WebP is not needed: storage only checks the declared type.
  const body = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });
  let path: string;

  beforeAll(async () => {
    path = `${userB.workspaceId}/test/${crypto.randomUUID()}.webp`;
    const upload = await admin.storage.from("slides").upload(path, body);
    if (upload.error) throw upload.error;
  });

  afterAll(async () => {
    await admin.storage.from("slides").remove([path]);
  });

  it("the buckets are private", async () => {
    const { data } = await admin.storage.listBuckets();
    const buckets = Object.fromEntries((data ?? []).map((bucket) => [bucket.id, bucket.public]));
    expect(buckets).toMatchObject({ slides: false, originals: false });

    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/slides/${path}`;
    expect((await fetch(url)).ok).toBe(false);
  });

  it("the owner can sign a URL and it serves the file", async () => {
    const signed = await userB.client.storage.from("slides").createSignedUrl(path, 60);
    expect(signed.error).toBeNull();
    const response = await fetch(signed.data!.signedUrl);
    expect(response.status).toBe(200);
  });

  it("another presenter and the publishable key cannot sign, read or list it", async () => {
    for (const client of [userA.client, publishableClient()]) {
      const signed = await client.storage.from("slides").createSignedUrl(path, 60);
      expect(signed.error).not.toBeNull();
      const download = await client.storage.from("slides").download(path);
      expect(download.error).not.toBeNull();
      const listed = await client.storage.from("slides").list(`${userB.workspaceId}/test`);
      expect(listed.data ?? []).toEqual([]);
    }
  });

  it("presenters cannot write to storage directly, even in their own workspace", async () => {
    const own = `${userA.workspaceId}/test/${crypto.randomUUID()}.webp`;
    const upload = await userA.client.storage.from("slides").upload(own, body);
    expect(upload.error).not.toBeNull();

    const overwrite = await userB.client.storage.from("slides").update(path, body);
    expect(overwrite.error).not.toBeNull();
    await userB.client.storage.from("slides").remove([path]);
    const still = await admin.storage.from("slides").download(path);
    expect(still.error).toBeNull();
  });
});
