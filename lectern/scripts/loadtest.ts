// Load test (build plan section 17.3). Simulates N participants in one
// presenter-paced session against a running stack and checks the targets in
// section 18.1.
//
//   pnpm loadtest -- --participants=300 --questions=5 --join-seconds=60
//
// Options:
//   --base=http://127.0.0.1:3000   the web app to test
//   --participants=300             how many people join
//   --questions=5                  how many questions the presenter asks
//   --join-seconds=60              joins are spread evenly over this long
//   --transport=poll|socket        how clients hear about changes
//   --env=apps/web/.env.local      where to read the Supabase URL and keys
//
// It creates its own presenter, deck and session through the public API and
// deletes them at the end. Run it against a production build (`pnpm build`,
// then `pnpm --filter @lectern/web start`), not the development server.
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const args = new Map(
  process.argv
    .slice(2)
    .filter((arg) => arg.startsWith("--"))
    .map((arg) => {
      const [key, value = "true"] = arg.slice(2).split("=");
      return [key, value] as const;
    }),
);
const option = (name: string, fallback: string) => args.get(name) ?? fallback;
const BASE = option("base", "http://127.0.0.1:3000").replace(/\/$/, "");
const PARTICIPANTS = Number(option("participants", "300"));
const QUESTIONS = Number(option("questions", "5"));
const JOIN_SECONDS = Number(option("join-seconds", "60"));
const TRANSPORT = option("transport", "poll") as "poll" | "socket";

const env = Object.fromEntries(
  readFileSync(option("env", "apps/web/.env.local"), "utf8")
    .split("\n")
    .filter((line) => line.includes("=") && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);
const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL as string;
const PUBLISHABLE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string;
const SECRET_KEY = env.SUPABASE_SECRET_KEY as string;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
};
const ms = (value: number) => (Number.isNaN(value) ? "n/a" : `${Math.round(value)} ms`);

// ---- The presenter: a real account, signed in the way the browser is. ----

async function presenterCookie(): Promise<{ cookie: string; userId: string }> {
  const email = `loadtest-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: SECRET_KEY,
      Authorization: `Bearer ${SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`Creating the presenter failed: ${await created.text()}`);
  const { id } = (await created.json()) as { id: string };

  const signedIn = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!signedIn.ok) throw new Error(`Signing in failed: ${await signedIn.text()}`);
  const session = await signedIn.text();

  // The cookie the Supabase server client reads: the session as base64url
  // JSON, split into numbered parts when long.
  const name = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
  const value = `base64-${Buffer.from(session).toString("base64url")}`;
  const SIZE = 3180;
  const parts =
    value.length <= SIZE
      ? [`${name}=${value}`]
      : Array.from(
          { length: Math.ceil(value.length / SIZE) },
          (_, index) => `${name}.${index}=${value.slice(index * SIZE, (index + 1) * SIZE)}`,
        );
  return { cookie: parts.join("; "), userId: id };
}

async function removePresenter(userId: string): Promise<void> {
  const headers = { apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}` };
  // The workspace first (decks, sessions and answers go with it), then the user.
  const members = await fetch(
    `${SUPABASE_URL}/rest/v1/workspace_members?user_id=eq.${userId}&select=workspace_id`,
    { headers },
  );
  for (const row of (await members.json()) as { workspace_id: string }[]) {
    await fetch(`${SUPABASE_URL}/rest/v1/workspaces?id=eq.${row.workspace_id}`, {
      method: "DELETE",
      headers,
    });
  }
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, { method: "DELETE", headers });
}

async function call<T>(path: string, cookie: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Cookie: cookie,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok)
    throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
  return (response.status === 204 ? null : await response.json()) as T;
}

// ---- One simulated participant (build plan section 8.2). ----

type State = {
  v: number;
  item: { id: string; type: string; status: string; my_response: unknown } | null;
};

const stats = {
  joinOk: 0,
  joinFailed: 0,
  joinMs: [] as number[],
  stateMs: [] as number[],
  responseMs: [] as number[],
  responseFailed: 0,
  stateFailed: 0,
  sockets: 0,
};

class Participant {
  private cookie = "";
  private version = -1;
  private answered = new Set<string>();
  private stopped = false;
  private fetching = false;
  private again = false;
  private socket: WebSocket | null = null;
  private subscribed = false;
  // True once this client's socket has subscribed. A client the realtime
  // service turns away (it has a connection cap) stays on polling.
  get onSocket(): boolean {
    return this.subscribed;
  }
  // When this client first held each version.
  readonly heldAt = new Map<number, number>();

  private readonly sessionId: string;
  private readonly code: string;

  constructor(sessionId: string, code: string) {
    this.sessionId = sessionId;
    this.code = code;
  }

  async join(): Promise<boolean> {
    const started = performance.now();
    try {
      const response = await fetch(`${BASE}/api/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: this.code }),
      });
      const cookie = response.headers.getSetCookie()[0]?.split(";")[0];
      if (response.status !== 201 || !cookie) throw new Error(String(response.status));
      this.cookie = cookie;
      await this.fetchState();
      stats.joinMs.push(performance.now() - started);
      stats.joinOk += 1;
    } catch {
      stats.joinFailed += 1;
      return false;
    }
    if (TRANSPORT === "socket") this.openSocket();
    void this.pollLoop();
    return true;
  }

  stop(): void {
    this.stopped = true;
    this.socket?.close();
  }

  // Polls the version every 3 seconds without a socket, or every 20 with one.
  private async pollLoop(): Promise<void> {
    while (!this.stopped) {
      await sleep(this.subscribed ? 20_000 : 3_000);
      if (this.stopped) return;
      try {
        const response = await fetch(`${BASE}/api/s/${this.sessionId}/version`);
        const { v } = (await response.json()) as { v: number };
        if (v > this.version) void this.fetchState();
      } catch {
        // The next tick tries again.
      }
    }
  }

  private openSocket(): void {
    const url = `${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${PUBLISHABLE_KEY}&vsn=1.0.0`;
    const socket = new WebSocket(url);
    this.socket = socket;
    const topic = `realtime:session-${this.sessionId}`;
    let ref = 0;
    const send = (event: string, payload: unknown, to = topic) =>
      socket.send(JSON.stringify({ topic: to, event, payload, ref: String((ref += 1)) }));
    let heartbeat: NodeJS.Timeout | undefined;
    socket.addEventListener("open", () => {
      send("phx_join", {
        config: { broadcast: { ack: false, self: false }, presence: { key: "" }, private: false },
      });
      heartbeat = setInterval(() => send("heartbeat", {}, "phoenix"), 25_000);
    });
    socket.addEventListener("message", (message) => {
      const frame = JSON.parse(String(message.data)) as {
        event: string;
        payload?: { status?: string };
      };
      if (frame.event === "phx_reply" && frame.payload?.status === "ok" && !this.subscribed) {
        this.subscribed = true;
        stats.sockets += 1;
      }
      // Any broadcast is only a prompt to refetch, after a short random wait.
      if (frame.event === "broadcast") {
        setTimeout(() => void this.fetchState(), Math.random() * 300);
      }
    });
    socket.addEventListener("close", () => {
      clearInterval(heartbeat);
      if (this.subscribed) stats.sockets -= 1;
      this.subscribed = false;
    });
    socket.addEventListener("error", () => undefined);
  }

  private async fetchState(): Promise<void> {
    if (this.fetching) {
      this.again = true;
      return;
    }
    this.fetching = true;
    try {
      const started = performance.now();
      const response = await fetch(`${BASE}/api/s/${this.sessionId}/state`, {
        headers: { Cookie: this.cookie },
      });
      if (!response.ok) throw new Error(String(response.status));
      const state = (await response.json()) as State;
      stats.stateMs.push(performance.now() - started);
      if (state.v > this.version) {
        this.version = state.v;
        this.heldAt.set(state.v, performance.now());
      }
      const item = state.item;
      if (
        item &&
        item.type === "mcq" &&
        item.status === "open" &&
        !item.my_response &&
        !this.answered.has(item.id)
      ) {
        this.answered.add(item.id);
        // People take between 1 and 10 seconds to answer.
        setTimeout(() => void this.answer(item.id), 1_000 + Math.random() * 9_000);
      }
    } catch {
      stats.stateFailed += 1;
    } finally {
      this.fetching = false;
      if (this.again) {
        this.again = false;
        void this.fetchState();
      }
    }
  }

  private async answer(itemId: string): Promise<void> {
    const started = performance.now();
    try {
      const response = await fetch(`${BASE}/api/s/${this.sessionId}/responses`, {
        method: "POST",
        headers: { Cookie: this.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          session_item_id: itemId,
          payload: { option_ids: [Math.random() < 0.6 ? "a" : "b"] },
        }),
      });
      // A late answer to a question that has closed is not a failure.
      if (!response.ok && response.status !== 409) throw new Error(String(response.status));
      if (response.ok) stats.responseMs.push(performance.now() - started);
    } catch {
      stats.responseFailed += 1;
    }
  }
}

// ---- The run. ----

async function main(): Promise<void> {
  console.log(
    `Load test: ${PARTICIPANTS} participants, ${QUESTIONS} questions, joins over ${JOIN_SECONDS} s, transport ${TRANSPORT}, against ${BASE}.`,
  );
  const presenter = await presenterCookie();
  const participants: Participant[] = [];
  let sessionId = "";
  try {
    const { deck } = await call<{ deck: { id: string } }>("/api/decks", presenter.cookie, {
      method: "POST",
      body: JSON.stringify({ title: "Load test" }),
    });
    for (let index = 0; index < QUESTIONS; index += 1) {
      await call(`/api/decks/${deck.id}/items`, presenter.cookie, {
        method: "POST",
        body: JSON.stringify({
          type: "mcq",
          position: index,
          content: {
            prompt: `Question ${index + 1}`,
            options: [
              { id: "a", text: "First" },
              { id: "b", text: "Second" },
            ],
          },
          answer_key: { correct_option_ids: ["a"] },
        }),
      });
    }
    const { session } = await call<{ session: { id: string; join_code: string } }>(
      `/api/decks/${deck.id}/sessions`,
      presenter.cookie,
      { method: "POST", body: "{}" },
    );
    sessionId = session.id;

    // Everyone joins, spread evenly over the join window.
    const joining: Promise<boolean>[] = [];
    for (let index = 0; index < PARTICIPANTS; index += 1) {
      const participant = new Participant(session.id, session.join_code);
      participants.push(participant);
      joining.push(participant.join());
      await sleep((JOIN_SECONDS * 1000) / PARTICIPANTS);
    }
    await Promise.all(joining);
    if (TRANSPORT === "socket") await sleep(3_000);
    console.log(
      `Joined: ${stats.joinOk} of ${PARTICIPANTS}.` +
        (TRANSPORT === "socket" ? ` Sockets subscribed: ${stats.sockets}.` : ""),
    );

    // The presenter runs the session. Each action is timed from the moment
    // it is sent to the moment each client holds the resulting version.
    const actions: { name: string; sentAt: number; version: number; tookMs: number }[] = [];
    let version = (
      await call<{ v: number }>(`/api/sessions/${session.id}/presenter-state`, presenter.cookie)
    ).v;
    const act = async (action: string) => {
      const sentAt = performance.now();
      const reply = await call<{ state: { v: number } }>(
        `/api/sessions/${session.id}/actions`,
        presenter.cookie,
        { method: "POST", body: JSON.stringify({ action, expected_version: version }) },
      );
      version = reply.state.v;
      actions.push({ name: action, sentAt, version, tookMs: performance.now() - sentAt });
    };

    await act("start"); // Opens the first question.
    for (let index = 0; index < QUESTIONS; index += 1) {
      await sleep(12_000); // Time for everyone to answer.
      await act("reveal");
      await sleep(6_000);
      if (index < QUESTIONS - 1) await act("next");
    }
    await sleep(6_000);

    // How long each action took to reach each client. Clients on a socket
    // and clients on the polling fallback have different targets (build plan
    // section 18.1), so they are measured apart.
    const joined = participants.filter((participant) => participant.heldAt.size > 0);
    const delayFor = (participant: Participant, version: number, sentAt: number) => {
      // The first version at or after the action's that this client held.
      let at = Infinity;
      for (const [held, time] of participant.heldAt) {
        if (held >= version && time < at) at = time;
      }
      return at - sentAt;
    };
    const groups = [
      { name: "socket", targetMs: 2_000, clients: joined.filter((client) => client.onSocket) },
      { name: "polling", targetMs: 5_000, clients: joined.filter((client) => !client.onSocket) },
    ].filter((group) => group.clients.length > 0);
    const reach = actions.map((action) => ({
      name: action.name,
      tookMs: action.tookMs,
      p95: groups.map((group) =>
        percentile(
          group.clients.map((client) => delayFor(client, action.version, action.sentAt)),
          95,
        ),
      ),
    }));
    const responsesExpected = stats.joinOk * QUESTIONS;

    const results = [
      {
        name: "Joins succeed",
        value: `${stats.joinOk} of ${PARTICIPANTS}`,
        pass: stats.joinOk === PARTICIPANTS,
      },
      {
        name: "Slowest join (target under 5 s)",
        value: ms(Math.max(...stats.joinMs)),
        pass: Math.max(...stats.joinMs) < 5_000,
      },
      ...groups.map((group, index) => {
        const worst = Math.max(...reach.map((entry) => entry.p95[index]!));
        return {
          name: `Action to 95% of the ${group.clients.length} clients on ${group.name}, worst action (target ${group.targetMs / 1000} s)`,
          value: ms(worst),
          pass: worst <= group.targetMs,
        };
      }),
      {
        name: "Response p95 (target under 500 ms)",
        value: ms(percentile(stats.responseMs, 95)),
        pass: percentile(stats.responseMs, 95) < 500,
      },
    ];

    console.log("\nResults");
    for (const result of results) {
      console.log(`  ${result.pass ? "PASS" : "FAIL"}  ${result.name}: ${result.value}`);
    }
    console.log("\nDetail");
    console.log(
      `  Join p50 ${ms(percentile(stats.joinMs, 50))}, p95 ${ms(percentile(stats.joinMs, 95))}`,
    );
    console.log(
      `  State p50 ${ms(percentile(stats.stateMs, 50))}, p95 ${ms(percentile(stats.stateMs, 95))} over ${stats.stateMs.length} fetches (${stats.stateFailed} failed)`,
    );
    console.log(
      `  Response p50 ${ms(percentile(stats.responseMs, 50))}, p95 ${ms(percentile(stats.responseMs, 95))}; ${stats.responseMs.length} of ${responsesExpected} stored (${stats.responseFailed} failed)`,
    );
    for (const entry of reach) {
      const reached = groups
        .map((group, index) => `${group.name} ${ms(entry.p95[index]!)}`)
        .join(", ");
      console.log(
        `  ${entry.name.padEnd(7)} took ${ms(entry.tookMs)} to apply. 95% reached: ${reached}`,
      );
    }
    process.exitCode = results.every((result) => result.pass) ? 0 : 1;
  } finally {
    for (const participant of participants) participant.stop();
    if (sessionId) {
      await call(`/api/sessions/${sessionId}`, presenter.cookie, { method: "DELETE" }).catch(
        () => undefined,
      );
    }
    await removePresenter(presenter.userId).catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
