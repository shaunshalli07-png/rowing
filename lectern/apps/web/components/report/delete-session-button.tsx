"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/editor/client-api";

type Props = {
  sessionId: string;
  title: string;
  // Where to go afterwards. Without it the current page is refreshed.
  redirectTo?: string;
};

// Deletes a session and everything recorded in it, after a confirmation.
export function DeleteSessionButton({ sessionId, title, redirectTo = "/app" }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const remove = async () => {
    const sure = window.confirm(
      `Delete "${title}" and all its answers? Participants lose their review packs. This cannot be undone.`,
    );
    if (!sure) return;
    setPending(true);
    try {
      await api(`/api/sessions/${sessionId}`, { method: "DELETE" });
      router.push(redirectTo);
      router.refresh();
    } catch (caught) {
      window.alert(caught instanceof ApiError ? caught.message : "Could not delete the session.");
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      className="text-destructive"
      onClick={remove}
      disabled={pending}
      aria-label={`Delete session ${title}`}
    >
      {pending ? "Deleting" : "Delete session"}
    </Button>
  );
}
