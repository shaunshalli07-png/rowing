import Link from "next/link";
import { APP_NAME, JOIN_CODE_LENGTH } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function LandingPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-4 py-12">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="text-muted-foreground">
          {APP_NAME} puts lecture slides and live questions in one deck. Your audience follows along
          and answers on their phones, with no account and nothing to install.
        </p>
      </div>

      <form action="/join" method="get" className="space-y-3">
        <label htmlFor="code" className="block text-lg font-medium">
          Join a session
        </label>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="off"
          pattern={`[0-9 ]{${JOIN_CODE_LENGTH},${JOIN_CODE_LENGTH + 2}}`}
          title={`Enter the ${JOIN_CODE_LENGTH} digit code shown on the screen`}
          placeholder={`${JOIN_CODE_LENGTH} digit code`}
          aria-describedby="code-hint"
          required
        />
        <p id="code-hint" className="text-sm text-muted-foreground">
          Enter the code shown on the presenter&apos;s screen.
        </p>
        <Button type="submit" className="w-full">
          Join
        </Button>
      </form>

      <p className="text-sm">
        <Link href="/app" className="font-medium text-primary underline underline-offset-4">
          Sign in to present
        </Link>
        <span aria-hidden className="px-2 text-muted-foreground">
          |
        </span>
        <Link href="/privacy" className="font-medium text-primary underline underline-offset-4">
          Privacy
        </Link>
      </p>
    </main>
  );
}
