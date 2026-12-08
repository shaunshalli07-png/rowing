# Runbook

How to run, deploy and recover. Deployment, rollback, secret rotation and conversion reprocessing are written in Phase 8.

## Run locally

See the setup steps in `../README.md`.

## Local Supabase stack

- `pnpm db:start` starts every service, including Studio at http://127.0.0.1:54323.
- `pnpm db:start:core` starts only what the app needs (Postgres, Auth, REST, Realtime, Storage, Mailpit). Use it on slow connections or where some container images cannot be pulled.
- `pnpm db:stop` stops the stack. `pnpm db:reset` rebuilds the database from `supabase/migrations` and `supabase/seed.sql`.
- Magic link emails sent locally appear in Mailpit at http://127.0.0.1:54324.

## Environment files

`pnpm env:local` reads the URL and keys from the running local stack and writes `apps/web/.env.local` and `apps/worker/.env`. Both apps refuse to start, naming the missing variables, if any are absent.

## Database changes

1. Add a new SQL file to `supabase/migrations`. Enable row level security in the same file as any new table, and revoke new functions from `public` and `anon`.
2. `pnpm db:reset` to rebuild the local database.
3. `pnpm db:types` to regenerate `packages/shared/src/database.types.ts`, and commit it.
4. `pnpm test:db` to run the row level security tests.

## Hosted Supabase project: sign in email

The magic link must point at the app, not at Supabase. In the hosted project's dashboard, under Authentication, set both the "Magic link" and "Confirm sign up" email templates to the contents of `supabase/templates/magic_link.html`, and set the site URL to the deployed app URL. Without this, sign in emails carry a link the app does not handle.
