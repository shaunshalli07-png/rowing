# Runbook

How to run, deploy and recover.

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

To run a failed job again after fixing the cause (see also "Reprocess a failed conversion" below):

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

## Deploy

Nothing has been deployed yet: this section is the procedure, written from the configuration in the repository. Three parts, in this order.

### 1. Supabase (London)

1. Create a project in the London region (eu-west-2). Free is enough for development. Move to Pro before any session above about 150 people: Free allows 200 realtime connections (see `LOADTEST.md`).
2. Apply the schema: `pnpm exec supabase link --project-ref <ref>`, then `pnpm exec supabase db push`. The migrations create the tables, the row level security policies, the functions and both private storage buckets.
3. Authentication: set the site URL to the app's URL, and set the email templates as described under "Hosted Supabase project: sign in email" above.
4. Note the project URL, the publishable key and the secret key for the next two parts.

### 2. Web app (Vercel)

1. Import the repository. Set the root directory to `apps/web` (or `lectern/apps/web` while the project lives inside another repository). `apps/web/vercel.json` pins the region to London.
2. Set the environment variables from `apps/web/.env.example`: the two `NEXT_PUBLIC_SUPABASE_` values, `SUPABASE_SECRET_KEY`, `PARTICIPANT_TOKEN_SECRET` (`openssl rand -base64 48`) and `NEXT_PUBLIC_APP_URL` (the final address, which the QR codes use).
3. Deploy. Then check: `/join` loads, sign in by magic link works, and a deck can be created.

### 3. Conversion worker (Fly.io, London)

1. `fly apps create lectern-worker` (or another name, changed in `apps/worker/fly.toml`).
2. `fly secrets set SUPABASE_URL=... SUPABASE_SECRET_KEY=... --app lectern-worker`
3. From the repository root: `fly deploy . --config apps/worker/fly.toml --dockerfile apps/worker/Dockerfile`
4. Check `fly checks list --app lectern-worker` shows the health check passing, then upload a small PDF in the editor and watch it convert.

### After the first deploy

1. Run a whole session on a real phone on mobile data: join by QR code, slides, a question, reveal, end, review pack. This is the last acceptance test of the build and has not been done yet.
2. Run the load test against the deployed app (`LOADTEST.md`).

## Roll back

- **Web app:** in Vercel, promote the previous deployment ("Instant Rollback"). Sessions in progress carry on: all state is in the database.
- **Worker:** `fly releases --app lectern-worker`, then `fly deploy --image <the previous image>`. A job cut short is claimed again after ten minutes.
- **Database:** migrations only add. If a release that needed a new migration is rolled back, the older code still runs against the newer schema, so leave the schema in place. To undo a migration, write a new one that reverses it. Never edit or delete a migration that has been applied.

## Rotate secrets

- **`PARTICIPANT_TOKEN_SECRET`:** set a new value in Vercel and redeploy. Every participant cookie stops working, so do it between sessions. Anyone in a running session is asked to join again, and gets a new identity. Review pack links still work, because they do not use this secret. The scrambled network addresses used for rate limiting also change, which only resets those counters.
- **`SUPABASE_SECRET_KEY`:** create a new secret key in the Supabase dashboard, set it in Vercel and in Fly (`fly secrets set`), redeploy both, check that a conversion and a join both work, then delete the old key.
- **Publishable key:** the same steps, for `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Vercel. Open pages keep working on polling until they reload.
- **If the secret key has leaked,** rotate it at once, then review recent rows in `usage_events` and the storage buckets, because that key bypasses row level security.

## Reprocess a failed conversion

1. Find the job and why it failed. The presenter sees `error`; the worker log has the detail on lines starting `[job {id}]`.

   ```sql
   select id, original_name, status, attempts, error, finished_at, original_removed_at
   from conversion_jobs
   where deck_id = '...'
   order by created_at desc;
   ```

2. If the file itself is the problem (damaged, too long, password protected), there is nothing to rerun: the presenter needs to upload a corrected file.
3. If the cause was on our side and is fixed, and `original_removed_at` is null, queue it again:

   ```sql
   update conversion_jobs
   set status = 'queued', attempts = 0, error = null, locked_at = null, finished_at = null
   where id = '...';
   ```

   The worker picks it up within a few seconds and inserts the slides at the position first asked for.

4. If `original_removed_at` is set, the upload has been cleaned up (7 days after the job finished). Ask the presenter to upload again.

## Daily maintenance

One worker runs the cleanup a minute after it starts and then once a day. Its log line starts `Maintenance done:` and gives the counts. It:

- ends sessions left running (live for more than 24 hours, or in the lobby for more than 7 days);
- deletes participants, answers and flags once a workspace's retention period has passed since the session ended;
- removes uploaded originals 7 days after their conversion finished;
- removes slide images that no deck and no past session uses, once they are a day old;
- drops rate limit counters older than a day.

To run it by hand: `select cleanup_expired_data();` in the SQL editor does the database part. With more than one worker, set `MAINTENANCE=off` on all but one.

## Rate limits

- Wrong join codes: 30 a minute for each network. After that the network is refused for the rest of the minute, even with a correct code. People already in a session are not affected.
- Answers: 20 a minute for each participant.
- If a room reports "Too many wrong codes from this network", wait a minute. To clear it at once: `delete from rate_limits where key like 'join-fail:%';`

## Before a large session

- The Supabase plan allows more realtime connections than there will be people (plus two for the presenter). If not, the extra phones still work, updating about every 3 seconds.
- The worker is healthy and any slides are already converted.
- The projector view has been opened once on the lecture theatre machine.
