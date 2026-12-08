"use client";

import { useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

// Tells a participant their phone has lost its connection. Nothing they have
// sent is lost, and the view catches up by itself when the connection returns.
export function OfflineBanner() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;
  return (
    <p
      role="status"
      data-testid="offline-banner"
      className="border-b border-border bg-foreground px-4 py-2 text-center text-sm font-medium text-background"
    >
      You are offline. This page will catch up when your connection returns.
    </p>
  );
}
