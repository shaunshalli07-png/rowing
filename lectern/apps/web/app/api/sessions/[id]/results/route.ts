import { errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import type { ItemResults, ResultsPayload } from "@/lib/session/types";

const HEADERS = { "Cache-Control": "private, no-cache" } as const;

// Aggregated results for one item, plus the participant count. Polled about
// once a second by the console and projector, so it answers 304 when the
// response count, latest update and participant count are all unchanged.
// Without ?item= it returns the participant count only (for the lobby).
// The console asks with ?view=console and is sent hidden entries too, marked
// as hidden. The projector is never sent them.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/results">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");
  const itemId = new URL(request.url).searchParams.get("item");
  if (itemId !== null && !isUuid(itemId)) return errors.notFound("Item");
  // A slide has no results, but the console shows how many people are lost.
  const slideId = new URL(request.url).searchParams.get("slide");
  if (slideId !== null && !isUuid(slideId)) return errors.notFound("Item");
  const forConsole = new URL(request.url).searchParams.get("view") === "console";
  const { supabase } = auth.ctx;

  const [session, participants, latest, lost] = await Promise.all([
    supabase.from("sessions").select("id, state_version").eq("id", id).maybeSingle(),
    supabase.from("participants").select("id", { count: "exact", head: true }).eq("session_id", id),
    itemId
      ? supabase
          .from("responses")
          .select("updated_at", { count: "exact" })
          .eq("session_id", id)
          .eq("session_item_id", itemId)
          .order("updated_at", { ascending: false })
          .limit(1)
      : null,
    slideId
      ? supabase
          .from("confusion_flags")
          .select("participant_id", { count: "exact", head: true })
          .eq("session_item_id", slideId)
      : null,
  ]);
  if (!session.data) return errors.notFound("Session");

  const responseCount = latest?.count ?? 0;
  const lastUpdate = latest?.data?.[0]?.updated_at ?? "none";
  // The version is part of it because hiding a word changes no response row.
  const etag = `"${itemId ?? slideId ?? "lobby"}:${forConsole ? "c" : "p"}:${session.data.state_version}:${responseCount}:${lastUpdate}:${participants.count ?? 0}:${lost?.count ?? 0}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ...HEADERS, ETag: etag } });
  }

  let results: ItemResults | null = null;
  if (itemId) {
    const { data, error } = await supabase.rpc("item_results", {
      p_session_item_id: itemId,
      p_include_hidden: forConsole,
    });
    if (error) {
      console.error("Loading results failed:", error.message);
      return errors.server();
    }
    results = data as ItemResults | null;
  }

  const payload: ResultsPayload = {
    participant_count: participants.count ?? 0,
    response_count: responseCount,
    lost_count: lost?.count ?? 0,
    results,
  };
  return Response.json(payload, { headers: { ...HEADERS, ETag: etag } });
}
