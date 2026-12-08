import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ParticipantView } from "@/components/live/participant-view";
import { normaliseJoinCode } from "@/lib/join-code";
import { currentParticipantId } from "@/lib/session/participant";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Live session" };

// Finds the session this browser joined with this code. A code is reused once
// its session ends, so the participant cookie decides which session is meant.
export default async function LivePage({ params }: PageProps<"/j/[code]/live">) {
  const code = normaliseJoinCode((await params).code);
  if (code) {
    const { data: sessions } = await createAdminClient()
      .from("sessions")
      .select("id, status")
      .eq("join_code", code)
      .order("created_at", { ascending: false })
      .limit(5);

    for (const session of sessions ?? []) {
      if (await currentParticipantId(session.id)) {
        return <ParticipantView sessionId={session.id} code={code} />;
      }
    }
    if ((sessions ?? []).some((session) => session.status !== "ended")) redirect(`/j/${code}`);
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-12 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Session not found</h1>
      <p className="text-muted-foreground">It may have ended, or the code is wrong.</p>
      <Link href="/join" className="font-medium text-primary underline underline-offset-4">
        Enter a code
      </Link>
    </main>
  );
}
