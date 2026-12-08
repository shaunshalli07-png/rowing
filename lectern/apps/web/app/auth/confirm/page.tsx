import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { confirmSignIn } from "./actions";

export const metadata: Metadata = { title: `Sign in to ${APP_NAME}`, robots: { index: false } };

// The link in the email lands here. Signing in takes a button press rather than
// happening on page load, because email scanners open links and would
// otherwise use up the one-time token before the presenter does.
async function ConfirmForm({ searchParams }: Pick<PageProps<"/auth/confirm">, "searchParams">) {
  const { token_hash: tokenHash } = await searchParams;
  if (typeof tokenHash !== "string" || tokenHash === "") redirect("/sign-in?error=link");

  return (
    <form action={confirmSignIn}>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <Button type="submit" className="w-full">
        Continue to {APP_NAME}
      </Button>
    </form>
  );
}

export default function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Finish signing in</h1>
        <p className="text-muted-foreground">Press the button to sign in on this device.</p>
      </div>
      <Suspense>
        <ConfirmForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
