# Load test

Build plan sections 17.3 and 18.1. The script is `scripts/loadtest.ts`.

## How to run it

1. Start the local Supabase stack and write the environment files (`pnpm db:start:core`, `pnpm env:local`).
2. Build and start the web app in production mode: `pnpm build`, then `pnpm --filter @lectern/web start`. Do not test the development server: it compiles pages on demand and is many times slower.
3. Run `pnpm loadtest --participants=300 --questions=5 --join-seconds=60`. Add `--transport=socket` for clients on realtime sockets. Without it clients poll, as a phone does when its socket is blocked.

To test a deployed environment, pass `--base=https://your-app` and `--env=` with a file holding that environment's Supabase URL and keys. The script creates its own presenter, deck and session and deletes them at the end.

Each simulated participant behaves as the sync protocol in section 8.2 says: join, fetch state, then either subscribe to the session channel and refetch 0 to 300 ms after any message, or poll the version every 3 seconds. Each answers 1 to 10 seconds after a question opens. The presenter starts, then for each question waits 12 seconds, reveals, waits 6 and moves on. The script exits with an error if any target is missed.

## Result: 8 December 2026, local stack

One machine with 4 CPU cores and 16 GB ran everything: the load generator, the Next.js server (one Node process, production build), Postgres, the REST gateway and Realtime. 300 participants, 5 questions, joins spread over 60 seconds.

| Target (section 18.1)                                      | Polling run                         | Socket run                          | Result |
| ---------------------------------------------------------- | ----------------------------------- | ----------------------------------- | ------ |
| Every join succeeds, each within 5 seconds                 | 300 of 300, slowest 76 ms           | 300 of 300, slowest 52 ms           | Pass   |
| 95% of clients on sockets hold a new item within 2 seconds | not applicable                      | worst action 674 ms (200 clients)   | Pass   |
| 95% of clients on polling hold a new item within 5 seconds | worst action 2,959 ms (300 clients) | worst action 3,009 ms (100 clients) | Pass   |
| Response submission p95 under 500 ms                       | 25 ms                               | 15 ms                               | Pass   |

Other measurements:

- State endpoint: p50 15 ms and p95 38 ms when polling. With sockets, where 200 clients refetch within the same 300 ms, p50 61 ms and p95 318 ms.
- Presenter actions took 110 to 230 ms to apply, including the broadcast.
- Answers stored: 1,481 of 1,500 when polling and 1,498 of 1,500 on sockets. The rest arrived after the presenter had revealed the answer (a participant who takes 10 seconds, plus up to 3 seconds of polling delay, against a 12 second window) and were correctly refused. None failed.
- No request failed in either run.

The fourth target in section 18.1, slide images under 300 KB at 1920 px, is checked by the conversion tests in `apps/worker`, not by this script.

## What the socket run showed

Only 200 of the 300 clients got a socket. The local Realtime service has a cap of 200 concurrent connections and turned the rest away, which is also the cap on Supabase's Free plan. The other 100 clients fell back to polling without any error and stayed inside the polling target. This is pitfall 3 in section 19 of the plan, seen in practice:

- **Before a session of more than about 150 people, the project must be on a plan with a higher connection cap** (the owner's decision 2 in `DECISIONS.md` already says Pro before any session above 150). The presenter's console and projector also hold a socket each.
- If the cap is reached anyway, nobody is locked out. Those clients update within 3 seconds or so instead of under 1.

## One change made because of this test

Each request used to build its own Supabase secret key client. Under 300 simultaneous refetches that was a visible share of the time on the state endpoint, so `createAdminClient` now returns one client for each server process. It holds no session and no user state. The broadcast helper keeps a client of its own, because it opens and removes a realtime channel.

The plan's larger option, splitting state into a CDN cached part and a small per-participant part, was not needed and has not been done.

## What this does not show

- **It is not the deployed environment.** Latency to a hosted database, cold starts on Vercel and real mobile networks are not in these numbers. Run the same script against staging before the first large session.
- **The load generator shared the machine with the server,** so the numbers are, if anything, pessimistic about the server and optimistic about the network.
- **One session only.** Several large sessions at once were not tested.
