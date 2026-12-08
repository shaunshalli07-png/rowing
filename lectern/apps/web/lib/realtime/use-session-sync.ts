"use client";

import { createClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { publicEnv } from "@/lib/env-public";
import { ApiError, api } from "@/lib/editor/client-api";
import { sessionChannel } from "@/lib/session/types";
import { SessionSync } from "./session-sync";

// One realtime client per page. It holds only the publishable key and no
// session: it exists to open a socket, and reads nothing from Postgres.
let realtimeClient: ReturnType<typeof createClient> | null = null;
function realtime() {
  realtimeClient ??= createClient(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return realtimeClient;
}

type Options<S> = {
  sessionId: string;
  stateUrl: string;
  initialState?: S;
  jitterMs?: number;
};

export type SyncResult<S> = {
  state: S | null;
  error: ApiError | null;
  // Replace the state directly, for example with the reply to an action.
  accept: (state: S) => void;
  refresh: () => void;
};

// Keeps a copy of the session state in step with the server (build plan
// section 8.2): fetch, subscribe, poll as a fallback and a safety net, and
// refetch when the tab wakes or the network returns.
export function useSessionSync<S extends { v: number }>(options: Options<S>): SyncResult<S> {
  const { sessionId, stateUrl, initialState, jitterMs } = options;
  const [state, setState] = useState<S | null>(initialState ?? null);
  const [error, setError] = useState<ApiError | null>(null);
  const syncRef = useRef<SessionSync<S> | null>(null);
  const initialRef = useRef(initialState);

  useEffect(() => {
    const sync = new SessionSync<S>({
      jitterMs,
      fetchState: () => api<S>(stateUrl, { cache: "no-store" }),
      fetchVersion: async () => (await api<{ v: number }>(`/api/s/${sessionId}/version`)).v,
      onState: (next) => {
        setState(next);
        setError(null);
      },
      onError: (caught) => {
        // A dropped request is not worth showing: the next poll retries.
        if (caught instanceof ApiError && caught.status !== 0) setError(caught);
      },
    });
    syncRef.current = sync;
    if (initialRef.current) sync.accept(initialRef.current);
    sync.start();

    const client = realtime();
    const channel = client
      .channel(sessionChannel(sessionId))
      .on("broadcast", { event: "v" }, (message) => sync.handleMessage(message.payload))
      .subscribe((status) => sync.setSubscribed(status === "SUBSCRIBED"));

    // Phones suspend background tabs and drop sockets (plan section 19, item 8).
    const onVisible = () => {
      if (document.visibilityState === "visible") sync.wake();
    };
    const onOnline = () => sync.wake();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      sync.stop();
      syncRef.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      void client.removeChannel(channel);
    };
  }, [sessionId, stateUrl, jitterMs]);

  const accept = useCallback((next: S) => syncRef.current?.accept(next), []);
  const refresh = useCallback(() => void syncRef.current?.refetch(), []);
  return { state, error, accept, refresh };
}
