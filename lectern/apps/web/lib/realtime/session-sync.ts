// The sync protocol from build plan section 8.2, free of React and of the
// network so it can be tested with fake timers.
//
// The database is the only source of truth and the version is the clock. A
// realtime message is treated purely as a hint to refetch: nothing in it is
// rendered, and the version held here only ever comes from a state fetch.

export const SOCKET_DOWN_POLL_MS = 3_000;
export const SOCKET_UP_POLL_MS = 20_000;
export const MESSAGE_JITTER_MS = 300;

export type SyncOptions<S extends { v: number }> = {
  fetchState: () => Promise<S>;
  fetchVersion: () => Promise<number>;
  onState: (state: S) => void;
  onError?: (error: unknown) => void;
  // Spread of the delay before refetching after a message. Zero for the
  // presenter's own windows, where there is no herd to spread.
  jitterMs?: number;
  random?: () => number;
};

export class SessionSync<S extends { v: number }> {
  private version = -1;
  private socketUp = false;
  private stopped = true;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private jitterTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private again = false;

  constructor(private readonly options: SyncOptions<S>) {}

  get heldVersion(): number {
    return this.version;
  }

  get subscribed(): boolean {
    return this.socketUp;
  }

  start(): void {
    this.stopped = false;
    void this.refetch();
    this.schedulePoll();
  }

  stop(): void {
    this.stopped = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.jitterTimer) clearTimeout(this.jitterTimer);
    this.pollTimer = null;
    this.jitterTimer = null;
  }

  // State obtained another way, for example the reply to a presenter action.
  accept(state: S): void {
    if (state.v < this.version) return;
    this.version = state.v;
    this.options.onState(state);
  }

  // The socket entered or left the subscribed state.
  setSubscribed(subscribed: boolean): void {
    if (this.socketUp === subscribed) return;
    this.socketUp = subscribed;
    if (this.stopped) return;
    // Messages may have been missed while it was down.
    if (subscribed) void this.refetch();
    this.schedulePoll();
  }

  // Any message on the channel. The payload is untrusted (security rule 7.7):
  // `v` is used only to skip a fetch we clearly do not need.
  handleMessage(payload: unknown): void {
    if (this.stopped) return;
    const v = (payload as { v?: unknown } | null)?.v;
    if (typeof v === "number" && Number.isFinite(v) && v <= this.version) return;
    if (this.jitterTimer) return; // A refetch is already on its way.
    const jitter =
      (this.options.jitterMs ?? MESSAGE_JITTER_MS) * (this.options.random ?? Math.random)();
    this.jitterTimer = setTimeout(() => {
      this.jitterTimer = null;
      void this.refetch();
    }, jitter);
  }

  // Tab focus or network reconnect: fetch now.
  wake(): void {
    if (this.stopped) return;
    void this.refetch();
    this.schedulePoll();
  }

  async refetch(): Promise<void> {
    if (this.stopped) return;
    if (this.inFlight) {
      this.again = true;
      return;
    }
    this.inFlight = true;
    try {
      const state = await this.options.fetchState();
      if (!this.stopped && state.v >= this.version) {
        this.version = state.v;
        this.options.onState(state);
      }
    } catch (error) {
      if (!this.stopped) this.options.onError?.(error);
    } finally {
      this.inFlight = false;
      if (this.again) {
        this.again = false;
        void this.refetch();
      }
    }
  }

  private schedulePoll(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.stopped) return;
    const delay = this.socketUp ? SOCKET_UP_POLL_MS : SOCKET_DOWN_POLL_MS;
    this.pollTimer = setTimeout(() => void this.poll(), delay);
  }

  private async poll(): Promise<void> {
    if (this.stopped) return;
    try {
      const v = await this.options.fetchVersion();
      if (v !== this.version) await this.refetch();
    } catch (error) {
      if (!this.stopped) this.options.onError?.(error);
    } finally {
      this.schedulePoll();
    }
  }
}
