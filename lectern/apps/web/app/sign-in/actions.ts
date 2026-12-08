"use server";

import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type SignInState =
  | { status: "idle" }
  | { status: "sent"; email: string }
  | { status: "error"; message: string; email: string };

const emailSchema = z.email().max(254);

export async function requestMagicLink(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const raw = String(formData.get("email") ?? "").trim();
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email address.", email: raw };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: true, emailRedirectTo: `${serverEnv().NEXT_PUBLIC_APP_URL}/app` },
  });

  if (error) {
    console.error("Magic link request failed:", error.code ?? error.message);
    const message =
      error.status === 429
        ? "Too many sign in emails requested. Wait a minute and try again."
        : "We could not send the email. Try again in a moment.";
    return { status: "error", message, email: raw };
  }
  return { status: "sent", email: parsed.data };
}
