"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api, json } from "@/lib/editor/client-api";

const CHOICES = [
  { months: 1, label: "1 month" },
  { months: 3, label: "3 months" },
  { months: 6, label: "6 months" },
  { months: 12, label: "12 months" },
  { months: 24, label: "2 years" },
  { months: 36, label: "3 years" },
];

export function RetentionForm({ initial }: { initial: number }) {
  const id = useId();
  const [saved, setSaved] = useState(initial);
  const [months, setMonths] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setPending(true);
    setMessage(null);
    try {
      const reply = await api<{ retention_months: number }>(
        "/api/workspace",
        json("PATCH", { retention_months: months }),
      );
      setSaved(reply.retention_months);
      setMessage({ ok: true, text: "Saved." });
    } catch (caught) {
      setMessage({
        ok: false,
        text: caught instanceof ApiError ? caught.message : "Could not save. Try again.",
      });
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div>
        <label htmlFor={id} className="block text-sm font-medium">
          Delete participant data after
        </label>
        <select
          id={id}
          className="mt-1 min-h-11 rounded-md border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          value={months}
          onChange={(event) => {
            setMonths(Number(event.target.value));
            setMessage(null);
          }}
        >
          {CHOICES.map((choice) => (
            <option key={choice.months} value={choice.months}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={pending || months === saved}>
        {pending ? "Saving" : "Save"}
      </Button>
      {message ? (
        <p
          role={message.ok ? "status" : "alert"}
          className={message.ok ? "font-medium text-success" : "font-medium text-destructive"}
        >
          {message.text}
        </p>
      ) : null}
    </form>
  );
}

const PHRASE = "delete everything";

export function DeleteAccount() {
  const router = useRouter();
  const id = useId();
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const remove = async () => {
    setPending(true);
    setProblem(null);
    try {
      await api("/api/workspace", json("DELETE", { confirm: PHRASE }));
      router.push("/");
      router.refresh();
    } catch (caught) {
      setProblem(caught instanceof ApiError ? caught.message : "Could not delete. Try again.");
      setPending(false);
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void remove();
      }}
    >
      <label htmlFor={id} className="block text-sm font-medium">
        Type &quot;{PHRASE}&quot; to confirm
      </label>
      <Input
        id={id}
        autoComplete="off"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {problem ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="outline"
        className="text-destructive"
        disabled={pending || typed.trim().toLowerCase() !== PHRASE}
      >
        {pending ? "Deleting" : "Delete my account and all data"}
      </Button>
    </form>
  );
}
