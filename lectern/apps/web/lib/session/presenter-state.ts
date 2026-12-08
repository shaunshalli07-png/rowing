import "server-only";
import type { ItemType } from "@lectern/shared";
import type { PresenterContext } from "@/lib/api/presenter";
import type { ItemStatus, PresenterState } from "./types";
import { needsFreshUrl, signSessionSlideUrls } from "./urls";

type Supabase = PresenterContext["supabase"];

// Full state for the console and projector (build plan section 8.4). Read as
// the signed in presenter, so row level security decides whether it exists.
export async function loadPresenterState(
  supabase: Supabase,
  sessionId: string,
): Promise<PresenterState | null> {
  const { data: session } = await supabase
    .from("sessions")
    .select(
      "id, title, status, mode, identity_mode, join_code, results_on_screen, current_position, state_version",
    )
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return null;

  const loadItems = () =>
    supabase
      .from("session_items")
      .select(
        "id, position, type, status, content, answer_key, image_url, image_url_expires_at, extracted_text, speaker_notes",
      )
      .eq("session_id", sessionId)
      .in("position", [session.current_position, session.current_position + 1])
      .order("position");

  const [firstItems, total, participants] = await Promise.all([
    loadItems(),
    supabase
      .from("session_items")
      .select("id", { count: "exact", head: true })
      .eq("session_id", sessionId),
    supabase
      .from("participants")
      .select("id", { count: "exact", head: true })
      .eq("session_id", sessionId),
  ]);

  let items = firstItems;
  // Long sessions outlive a signed URL: renew the whole batch when close.
  const stale = (items.data ?? []).some(
    (item) => item.type === "slide" && needsFreshUrl(item.image_url_expires_at),
  );
  if (stale && session.status !== "ended") {
    await signSessionSlideUrls(sessionId);
    items = await loadItems();
  }

  const current = (items.data ?? []).find((item) => item.position === session.current_position);
  const next = (items.data ?? []).find((item) => item.position === session.current_position + 1);
  const live = session.status === "live";

  let responseCount = 0;
  if (live && current && current.type !== "slide") {
    const { count } = await supabase
      .from("responses")
      .select("id", { count: "exact", head: true })
      .eq("session_item_id", current.id);
    responseCount = count ?? 0;
  }

  return {
    v: session.state_version,
    session: {
      id: session.id,
      title: session.title,
      status: session.status as PresenterState["session"]["status"],
      mode: session.mode as PresenterState["session"]["mode"],
      identity_mode: session.identity_mode as PresenterState["session"]["identity_mode"],
      join_code: session.join_code,
      results_on_screen: session.results_on_screen,
    },
    position: session.current_position,
    total: total.count ?? 0,
    participant_count: participants.count ?? 0,
    item:
      live && current
        ? {
            id: current.id,
            position: current.position,
            type: current.type as ItemType,
            status: current.status as ItemStatus,
            content: current.content,
            answer_key: current.answer_key,
            image_url: current.image_url,
            alt_text: current.extracted_text?.trim() || null,
            speaker_notes: current.speaker_notes,
            response_count: responseCount,
          }
        : null,
    next:
      live && next
        ? { type: next.type as ItemType, content: next.content, image_url: next.image_url }
        : null,
  };
}
