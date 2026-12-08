import Link from "next/link";
import { Suspense } from "react";
import { APP_NAME } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { signOut } from "./actions";

async function Account() {
  const user = await requireUser();
  return (
    <div className="flex min-w-0 items-center gap-3">
      {user.email ? (
        <span className="hidden truncate text-sm text-muted-foreground sm:inline">
          {user.email}
        </span>
      ) : null}
      <form action={signOut}>
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </div>
  );
}

export default function PresenterLayout({ children }: LayoutProps<"/app">) {
  return (
    <>
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/app" className="text-lg font-semibold tracking-tight">
            {APP_NAME}
          </Link>
          <Suspense>
            <Account />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}
