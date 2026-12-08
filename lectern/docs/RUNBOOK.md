# Runbook

How to run, deploy and recover. Deployment, rollback, secret rotation and conversion reprocessing are written in Phase 8.

## Run locally

See the setup steps in `../README.md`.

## Local Supabase stack

- `pnpm db:start` starts every service, including Studio at http://127.0.0.1:54323.
- `pnpm db:start:core` starts only what the app needs (Postgres, Auth, REST, Realtime, Storage, Mailpit). Use it on slow connections or where some container images cannot be pulled.
- `pnpm db:stop` stops the stack. `pnpm db:reset` rebuilds the database from `supabase/migrations` and `supabase/seed.sql`.
- Magic link emails sent locally appear in Mailpit at http://127.0.0.1:54324.
