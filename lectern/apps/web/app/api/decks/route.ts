import { z } from "zod";
import { limit } from "@lectern/shared";
import { errors, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";

const bodySchema = z.object({ title: z.string().trim().min(1).max(200).optional() });

// Create a deck in the presenter's workspace.
export async function POST(request: Request): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const { data: membership } = await supabase
    .from("workspace_members")
    .select("workspace_id, workspaces(plan)")
    .eq("user_id", user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!membership?.workspaces) return errors.notFound("Workspace");

  const { count } = await supabase
    .from("decks")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", membership.workspace_id)
    .is("archived_at", null);
  const maxDecks = limit(membership.workspaces, "max_decks");
  if ((count ?? 0) >= maxDecks) {
    return jsonError(
      409,
      "deck_limit",
      `You have reached the limit of ${maxDecks} decks. Archive one to make room.`,
    );
  }

  const { data: deck, error } = await supabase
    .from("decks")
    .insert({
      workspace_id: membership.workspace_id,
      created_by: user.id,
      ...(body.data.title ? { title: body.data.title } : {}),
    })
    .select("id, title")
    .single();
  if (error) {
    console.error("Creating a deck failed:", error.message);
    return errors.server();
  }
  return Response.json({ deck }, { status: 201 });
}
