import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MESSAGE_JITTER_MS,
  SOCKET_DOWN_POLL_MS,
  SOCKET_UP_POLL_MS,
  SessionSync,
} from "@/lib/realtime/session-sync";

type State = { v: number; label: string };

function setup(options: { jitterMs?: number; random?: () => number } = {}) {
  const server = { v: 1 };
  const fetchState = vi.fn(async (): Promise<State> => ({
    v: server.v,
    label: `state ${server.v}`,
  }));
  const fetchVersion = vi.fn(async () => server.v);
  const onState = vi.fn<(state: State) => void>();
  const onError = vi.fn();
  const sync = new SessionSync<State>({ fetchState, fetchVersion, onState, onError, ...options });
  return { server, fetchState, fetchVersion, onState, onError, sync };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("SessionSync (build plan section 8.2)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fetches full state when it starts", async () => {
    const { sync, fetchState, onState } = setup();
    sync.start();
    await flush();
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenCalledWith({ v: 1, label: "state 1" });
    expect(sync.heldVersion).toBe(1);
    sync.stop();
  });

  it("refetches after a message, within the jitter window", async () => {
    const { sync, server, fetchState } = setup({ random: () => 1 });
    sync.start();
    await flush();
    sync.setSubscribed(true);
    await flush();
    fetchState.mockClear();

    server.v = 2;
    sync.handleMessage({ v: 2 });
    await vi.advanceTimersByTimeAsync(MESSAGE_JITTER_MS - 1);
    expect(fetchState).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(sync.heldVersion).toBe(2);
    sync.stop();
  });

  it("spreads refetches across clients using the random jitter", async () => {
    const delays = [0, 0.5, 1].map((fraction) => {
      const { sync, server, fetchState } = setup({ random: () => fraction });
      sync.start();
      return { sync, server, fetchState, fraction };
    });
    await flush();
    for (const client of delays) {
      client.fetchState.mockClear();
      client.server.v = 2;
      client.sync.handleMessage({ v: 2 });
    }
    await vi.advanceTimersByTimeAsync(1);
    expect(delays.map((client) => client.fetchState.mock.calls.length)).toEqual([1, 0, 0]);
    await vi.advanceTimersByTimeAsync(MESSAGE_JITTER_MS / 2);
    expect(delays.map((client) => client.fetchState.mock.calls.length)).toEqual([1, 1, 0]);
    await vi.advanceTimersByTimeAsync(MESSAGE_JITTER_MS / 2);
    expect(delays.map((client) => client.fetchState.mock.calls.length)).toEqual([1, 1, 1]);
    for (const client of delays) client.sync.stop();
  });

  it("skips the fetch when the message's version is not newer than the one held", async () => {
    const { sync, fetchState } = setup({ random: () => 0 });
    sync.start();
    await flush();
    fetchState.mockClear();

    sync.handleMessage({ v: 1 });
    sync.handleMessage({ v: 0 });
    await vi.advanceTimersByTimeAsync(MESSAGE_JITTER_MS);
    expect(fetchState).not.toHaveBeenCalled();
    sync.stop();
  });

  it("treats a malformed or spoofed message only as a prompt to refetch", async () => {
    const { sync, fetchState, onState } = setup({ random: () => 0 });
    sync.start();
    await flush();
    fetchState.mockClear();
    onState.mockClear();

    // A fake message claiming a huge version and carrying fake content.
    sync.handleMessage({ v: 999_999, item: { answer_key: "leaked" }, label: "fake" });
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchState).toHaveBeenCalledTimes(1);
    // The state shown, and the version held, come from the server only.
    expect(onState).toHaveBeenLastCalledWith({ v: 1, label: "state 1" });
    expect(sync.heldVersion).toBe(1);

    for (const junk of [null, undefined, "v", 7, {}, { v: "2" }, { v: Number.NaN }]) {
      sync.handleMessage(junk);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(sync.heldVersion).toBe(1);
    expect(onState).toHaveBeenLastCalledWith({ v: 1, label: "state 1" });
    sync.stop();
  });

  it("polls the version every 3 seconds while the socket is not subscribed", async () => {
    const { sync, server, fetchState, fetchVersion } = setup();
    sync.start();
    await flush();
    fetchState.mockClear();

    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    expect(fetchState).not.toHaveBeenCalled(); // Unchanged version: no refetch.

    server.v = 2;
    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(sync.heldVersion).toBe(2);

    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS * 3);
    expect(fetchVersion).toHaveBeenCalledTimes(5);
    sync.stop();
  });

  it("polls only every 20 seconds as a safety net while subscribed", async () => {
    const { sync, server, fetchState, fetchVersion } = setup();
    sync.start();
    await flush();
    sync.setSubscribed(true);
    await flush();
    fetchVersion.mockClear();
    fetchState.mockClear();

    await vi.advanceTimersByTimeAsync(SOCKET_UP_POLL_MS - 1);
    expect(fetchVersion).not.toHaveBeenCalled();

    // A change whose message never arrived is still picked up.
    server.v = 3;
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(sync.heldVersion).toBe(3);
    sync.stop();
  });

  it("falls back to fast polling when the socket drops, and refetches when it returns", async () => {
    const { sync, server, fetchState, fetchVersion } = setup();
    sync.start();
    await flush();
    sync.setSubscribed(true);
    await flush();
    fetchVersion.mockClear();

    sync.setSubscribed(false);
    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS);
    expect(fetchVersion).toHaveBeenCalledTimes(1);

    server.v = 4;
    fetchState.mockClear();
    sync.setSubscribed(true);
    await flush();
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(sync.heldVersion).toBe(4);
    sync.stop();
  });

  it("refetches at once on wake (tab focus or network reconnect)", async () => {
    const { sync, server, fetchState } = setup();
    sync.start();
    await flush();
    fetchState.mockClear();
    server.v = 5;
    sync.wake();
    await flush();
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(sync.heldVersion).toBe(5);
    sync.stop();
  });

  it("never shows an older state than the one it holds", async () => {
    const { sync, server, onState } = setup();
    sync.start();
    await flush();
    sync.accept({ v: 7, label: "from an action reply" });
    onState.mockClear();

    server.v = 6; // A slow, out of date response.
    await sync.refetch();
    expect(onState).not.toHaveBeenCalled();
    expect(sync.heldVersion).toBe(7);
    sync.stop();
  });

  it("runs one fetch at a time and one more for anything that arrived meanwhile", async () => {
    const { sync, fetchState } = setup();
    let release: (() => void) | undefined;
    fetchState.mockImplementation(
      () =>
        new Promise<State>((resolve) => {
          release = () => resolve({ v: 1, label: "slow" });
        }),
    );
    sync.start();
    void sync.refetch();
    void sync.refetch();
    void sync.refetch();
    expect(fetchState).toHaveBeenCalledTimes(1);
    release?.();
    await flush();
    expect(fetchState).toHaveBeenCalledTimes(2);
    release?.();
    await flush();
    expect(fetchState).toHaveBeenCalledTimes(2);
    sync.stop();
  });

  it("keeps polling after an error and reports it", async () => {
    const { sync, fetchVersion, onError } = setup();
    sync.start();
    await flush();
    fetchVersion.mockRejectedValueOnce(new Error("offline"));
    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS);
    expect(onError).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SOCKET_DOWN_POLL_MS);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    sync.stop();
  });

  it("does nothing after stop", async () => {
    const { sync, fetchState, fetchVersion } = setup({ random: () => 0 });
    sync.start();
    await flush();
    sync.stop();
    fetchState.mockClear();
    sync.handleMessage({ v: 99 });
    sync.wake();
    sync.setSubscribed(true);
    await vi.advanceTimersByTimeAsync(SOCKET_UP_POLL_MS * 2);
    expect(fetchState).not.toHaveBeenCalled();
    expect(fetchVersion).not.toHaveBeenCalled();
  });
});
