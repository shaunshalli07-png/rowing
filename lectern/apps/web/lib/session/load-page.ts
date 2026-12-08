import "server-only";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/api/http";
import { requireUser } from "@/lib/auth";
import { serverEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { loadPresenterState } from "./presenter-state";

// Shared by the console and projector pages.
export async function loadPresenterPage(sessionId: string) {
  await requireUser();
  if (!isUuid(sessionId)) notFound();
  const state = await loadPresenterState(await createClient(), sessionId);
  if (!state) notFound();

  const appUrl = serverEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    sessionId,
    initialState: state,
    joinUrl: `${appUrl}/j/${state.session.join_code}`,
    joinHost: new URL(appUrl).host,
  };
}
