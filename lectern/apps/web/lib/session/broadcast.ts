import "server-only";
import { createDedicatedAdminClient } from "@/lib/supabase/admin";
import { sessionChannel } from "./types";

// Tells connected clients that the session version changed (build plan
// section 8.1). Sent over HTTP, so no server socket is held. The message is
// only a hint to refetch: clients never render anything from it, and a
// failure here is harmless because every client also polls.
export async function broadcastVersion(sessionId: string, v: number): Promise<void> {
  const admin = createDedicatedAdminClient();
  const channel = admin.channel(sessionChannel(sessionId));
  try {
    const result = await channel.httpSend("v", { v }, { timeout: 3000 });
    if (!result.success) console.warn("Version broadcast failed:", result.error);
  } catch (error) {
    console.warn("Version broadcast failed:", error instanceof Error ? error.message : error);
  } finally {
    await admin.removeChannel(channel);
  }
}
