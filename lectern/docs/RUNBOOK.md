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

## Slide conversion worker

The worker turns uploaded PDF, PowerPoint and OpenDocument files into slide images. It polls the database for jobs, so it needs no inbound access apart from its health check.

- **Run it locally:** `pnpm --filter @lectern/worker dev`. It needs LibreOffice Impress (`soffice`) and Poppler (`pdfinfo`, `pdftoppm`, `pdftotext`) on the path. On Debian or Ubuntu: `sudo apt-get install libreoffice-impress poppler-utils`. On macOS: `brew install --cask libreoffice` and `brew install poppler`.
- **Run it in its container:** `docker compose up --build worker`, with the local Supabase stack running. This is the image that is deployed, limited to 1 vCPU and 1 GB.
- **Without a worker**, uploads of those files stay at "Waiting to convert". Image uploads (PNG, JPEG, WebP) do not need it.
- **Health:** `GET /health` on `PORT` (8080 by default) answers 200 while the worker is polling.
- **One job at a time per worker.** Run more instances to convert more files at once. They do not claim the same job.
- **Fonts decide how faithful slides look.** The image installs the list in build plan section 12.2. A machine without them will substitute fonts and shift text.

### Check a troublesome file

`pnpm --filter @lectern/worker exec node --import tsx scripts/convert-local.ts path/to/file.pptx` converts one file on this machine and prints the page count and timing, without touching storage or the database.

### When a conversion fails

The presenter sees the message stored in `conversion_jobs.error`. The detail is in the worker's log, on the lines starting `[job {id}]`.

- A file that is damaged, mislabelled, too long or password protected fails at once and is not retried.
- A fault on our side (storage or the database being away, LibreOffice crashing) is retried, up to three attempts in all.
- A job whose worker died is claimed again once its lock is ten minutes old.

To run a failed job again after fixing the cause (full procedure in Phase 8):

```sql
update conversion_jobs
set status = 'queued', attempts = 0, error = null, locked_at = null, finished_at = null
where id = '...';
```

### Fixtures and tests

- `pnpm --filter @lectern/worker test` runs the unit tests. No extra software needed.
- `pnpm --filter @lectern/worker test:convert` runs real conversions and the queue tests. It needs LibreOffice, Poppler and the local Supabase stack, and no other worker running, because the tests claim jobs themselves.
- `pnpm e2e` starts a worker of its own for the import tests.
- The fixtures in `apps/worker/fixtures` are built by `python3 scripts/make-fixtures.py` (needs `python-pptx`). They are committed, so run it only to change one.

## Database changes

1. Add a new SQL file to `supabase/migrations`. Enable row level security in the same file as any new table, and revoke new functions from `public` and `anon`.
2. `pnpm db:reset` to rebuild the local database.
3. `pnpm db:types` to regenerate `packages/shared/src/database.types.ts`, and commit it.
4. `pnpm test:db` to run the row level security tests.

## Hosted Supabase project: sign in email

The magic link must point at the app, not at Supabase. In the hosted project's dashboard, under Authentication, set both the "Magic link" and "Confirm sign up" email templates to the contents of `supabase/templates/magic_link.html`, and set the site URL to the deployed app URL. Without this, sign in emails carry a link the app does not handle.
