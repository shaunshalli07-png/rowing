import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { APP_NAME } from "@lectern/shared";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: `Sign in to ${APP_NAME}` };

async function LinkProblem({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const { error } = await searchParams;
  if (error !== "link") return null;
  return (
    <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
      That sign in link has expired or was already used. Ask for a new one below.
    </p>
  );
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to present</h1>
        <p className="text-muted-foreground">
          Enter your email address and we will send you a link. There is no password. Joining a
          session as a participant does not need an account.
        </p>
      </div>
      <Suspense>
        <LinkProblem searchParams={searchParams} />
      </Suspense>
      <SignInForm />
      <p className="text-sm">
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Back to the home page
        </Link>
      </p>
    </main>
  );
}
