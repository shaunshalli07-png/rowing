# Lectern

A live audience response platform. Uploaded lecture slides and interactive questions live in one ordered deck and are shown inline on every device.

The build follows `BUILD_PLAN.md` phase by phase. Deviations and decisions are recorded in `docs/DECISIONS.md`.

**Status:** all eight phases are built and tested locally. Not yet deployed: see "Not done, and why" under Phase 8 in `docs/DECISIONS.md`.

## Layout

```
apps/web          Next.js app (pages and route handlers)
apps/worker       Slide conversion service (PDF, PowerPoint and OpenDocument to slide images)
packages/shared   Zod schemas, types, entitlements and constants
supabase          Local stack config, migrations and seed data
docs              DECISIONS.md, RUNBOOK.md and LOADTEST.md
scripts           local environment setup and the load test (pnpm loadtest)
```

## Local setup

You need Node.js 22 or later, pnpm 10 and Docker (for the local Supabase stack).

```sh
cd lectern
pnpm install
pnpm db:start                 # local Supabase stack, applies the migrations
pnpm env:local                # writes apps/web/.env.local and apps/worker/.env
pnpm dev                      # http://localhost:3000
```

To sign in locally, ask for a link at http://localhost:3000/sign-in, then open the email in Mailpit at http://127.0.0.1:54324.

## Commands

| Command                                          | What it does                                            |
| ------------------------------------------------ | ------------------------------------------------------- |
| `pnpm dev`                                       | Run the web app                                         |
| `pnpm typecheck`                                 | TypeScript in every package                             |
| `pnpm lint`                                      | ESLint in every package, then a Prettier check          |
| `pnpm format`                                    | Format everything with Prettier                         |
| `pnpm test`                                      | Vitest unit tests in every package                      |
| `pnpm e2e`                                       | Playwright end to end tests (starts the web app itself) |
| `pnpm db:start`, `pnpm db:stop`, `pnpm db:reset` | Local Supabase stack                                    |

Before the first `pnpm e2e` on a new machine, run `pnpm --filter @lectern/web exec playwright install chromium`.

Converting PDF and PowerPoint files needs the worker: `pnpm --filter @lectern/worker dev`, with LibreOffice and Poppler installed (see `docs/RUNBOOK.md`). The import tests in `pnpm e2e` need them too.
