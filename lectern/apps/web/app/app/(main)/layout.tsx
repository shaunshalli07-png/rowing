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
      <Link href="/app/settings" className="text-sm font-medium underline underline-offset-4">
        Settings
      </Link>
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
        <div className="flex w-full items-center justify-between gap-4 px-4 py-3">
          <Link href="/app" className="text-lg font-semibold tracking-tight">
            {APP_NAME}
          </Link>
          <Suspense>
            <Account />
          </Suspense>
        </div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">{children}</main>
    </>
  );
}
