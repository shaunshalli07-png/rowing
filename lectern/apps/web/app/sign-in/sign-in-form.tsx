"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestMagicLink, type SignInState } from "./actions";

const initialState: SignInState = { status: "idle" };

export function SignInForm() {
  const [state, action, pending] = useActionState(requestMagicLink, initialState);

  if (state.status === "sent") {
    return (
      <div role="status" className="space-y-2 rounded-md border border-border bg-muted p-4">
        <p className="font-medium">Check your email</p>
        <p className="text-sm text-muted-foreground">
          We sent a sign in link to <span className="font-medium break-all">{state.email}</span>. It
          works once and expires in one hour.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3" noValidate>
      <label htmlFor="email" className="block font-medium">
        Email address
      </label>
      <Input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={state.status === "error" ? state.email : ""}
        aria-invalid={state.status === "error"}
        aria-describedby={state.status === "error" ? "email-error" : undefined}
        required
      />
      {state.status === "error" ? (
        <p id="email-error" role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Sending" : "Email me a sign in link"}
      </Button>
    </form>
  );
}
