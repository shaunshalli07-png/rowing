import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccount, RetentionForm } from "@/components/settings/settings-forms";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: membership } = await supabase
    .from("workspace_members")
    .select("role, workspaces(retention_months)")
    .eq("user_id", user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  const owner = membership?.role === "owner";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-10 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <section aria-labelledby="retention-heading" className="space-y-3">
        <h2 id="retention-heading" className="text-lg font-medium">
          How long to keep participant data
        </h2>
        <p className="text-muted-foreground">
          After this long, the names and answers from a session are deleted automatically. Your
          decks are not affected. See the{" "}
          <Link href="/privacy" className="font-medium text-primary underline underline-offset-4">
            privacy page
          </Link>{" "}
          for what participants are told.
        </p>
        {owner ? (
          <RetentionForm initial={membership?.workspaces?.retention_months ?? 12} />
        ) : (
          <p>Only the owner of the workspace can change this.</p>
        )}
      </section>

      {owner ? (
        <section aria-labelledby="delete-heading" className="space-y-3">
          <h2 id="delete-heading" className="text-lg font-medium">
            Delete your account
          </h2>
          <p className="text-muted-foreground">
            This deletes your decks, slides, sessions, every participant&apos;s answers and your
            sign in. It cannot be undone.
          </p>
          <DeleteAccount />
        </section>
      ) : null}
    </div>
  );
}
