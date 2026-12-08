"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { JOIN_CODE_LENGTH } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api, json } from "@/lib/editor/client-api";

type Props = { initialCode?: string; autoJoin?: boolean };

// Code entry. With autoJoin (the QR code deep link) it joins straight away.
export function JoinForm({ initialCode = "", autoJoin = false }: Props) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const [pending, setPending] = useState(autoJoin);
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);

  const join = async (value: string, displayName?: string) => {
    setPending(true);
    setProblem(null);
    try {
      const reply = await api<{ code: string }>(
        "/api/join",
        json("POST", { code: value, ...(displayName ? { display_name: displayName } : {}) }),
      );
      router.replace(`/j/${reply.code}/live`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "name_required") setNeedsName(true);
      setProblem(
        error instanceof ApiError && error.code === "name_required" && !displayName
          ? null
          : error instanceof ApiError
            ? error.message
            : "Could not join. Try again.",
      );
      setPending(false);
    }
  };

  useEffect(() => {
    if (!autoJoin || started.current) return;
    started.current = true;
    void join(initialCode);
    // Runs once for the deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void join(code, needsName ? name : undefined);
      }}
    >
      <label htmlFor="code" className="block text-lg font-medium">
        Session code
      </label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="off"
        maxLength={JOIN_CODE_LENGTH + 2}
        placeholder={`${JOIN_CODE_LENGTH} digit code`}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        aria-describedby={problem ? "join-problem" : undefined}
        aria-invalid={problem !== null}
        required
      />
      {needsName ? (
        <>
          <label htmlFor="display-name" className="block text-lg font-medium">
            Your name
          </label>
          <Input
            id="display-name"
            name="display_name"
            autoComplete="name"
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          <p className="text-sm text-muted-foreground">
            The presenter of this session will see your name next to your answers.
          </p>
        </>
      ) : null}
      {problem ? (
        <p id="join-problem" role="alert" className="text-sm font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Joining" : "Join"}
      </Button>
      <p className="text-sm text-muted-foreground">
        No account needed. We keep your answers for this session and do not ask who you are unless
        the presenter has asked for names.{" "}
        <Link href="/privacy" className="font-medium text-primary underline underline-offset-4">
          Privacy
        </Link>
      </p>
    </form>
  );
}
