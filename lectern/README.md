# Lectern

A live audience response platform. Uploaded lecture slides and interactive questions live in one ordered deck and are shown inline on every device.

The build follows `BUILD_PLAN.md` phase by phase. Deviations and decisions are recorded in `docs/DECISIONS.md`.

**Status:** Phase 0 (scaffold) complete.

## Layout

```
apps/web          Next.js app (pages and route handlers)
apps/worker       Slide conversion service (Phase 4)
packages/shared   Zod schemas, types, entitlements and constants
supabase          Local stack config, migrations and seed data
docs              DECISIONS.md and RUNBOOK.md
```

## Local setup

You need Node.js 22 or later, pnpm 10 and Docker (for the local Supabase stack).

```sh
cd lectern
pnpm install
pnpm db:start                 # prints the local URL and keys
cp apps/web/.env.example apps/web/.env.local
cp apps/worker/.env.example apps/worker/.env
pnpm dev                      # http://localhost:3000
```

Fill the `.env` files with the values printed by `pnpm db:start`. Nothing reads them until Phase 1.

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
