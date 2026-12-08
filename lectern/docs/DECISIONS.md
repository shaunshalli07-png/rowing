# Decisions

Dated entries for every deviation from `BUILD_PLAN.md` and every ambiguity resolved. Newest last.

## 2026-12-08: Phase 0

1. **The project lives in `lectern/`, not the repository root.** The plan assumes a fresh repository, but this repository already holds a rowing training tracker at its root (`index.html`, `app.js`, `README.md` and others). Building at the root would have overwritten its README and mixed two unrelated projects. Everything in section 14 of the plan sits under `lectern/` unchanged. The one exception is the GitHub Actions workflow, which GitHub only reads from `.github/workflows/` at the repository root: it is `lectern-ci.yml`, runs only when files under `lectern/` change, and uses `lectern` as its working directory. Moving to a dedicated repository later is a plain directory move. Owner to confirm.
2. **Supabase config is `supabase/config.jsonc`, not `config.toml`.** Supabase CLI 3.5 generates JSONC by default. Contents are equivalent.
3. **shadcn/ui is set up by hand.** The shadcn registry (`ui.shadcn.com`) is not reachable from the build environment, so `shadcn init` could not run. `components.json`, the `cn` helper and the `Button` and `Input` components were written by hand following shadcn conventions (class-variance-authority, tailwind-merge, CSS variable tokens). `pnpm dlx shadcn@latest add <component>` should work from a machine with normal network access. Dependencies added for this: `clsx`, `tailwind-merge`, `class-variance-authority`.
4. **System font stack instead of Geist.** The generated app loaded Geist through `next/font/google`, which needs a network fetch at build time. A system font stack avoids that, loads nothing on participant phones and keeps third parties out of the build.
5. **Design tokens live in `apps/web/app/globals.css`.** Tailwind 4 is configured in CSS, so that file is the single token file the plan asks for.
6. **TypeScript 5, not 7.** `typescript-eslint` does not yet support TypeScript 7, and the Next.js template pins 5. All packages use `^5`.
7. **`packages/shared` is consumed as TypeScript source.** No build step. Next.js compiles it through `transpilePackages`, and the worker runs through `tsx`.
8. **`noUncheckedIndexedAccess` is on** in addition to `strict`, in every package.
9. **Next.js 16.5 conventions checked against the bundled docs** (`apps/web/node_modules/next/dist/docs`): the request interception file is `proxy.ts` (formerly middleware), route `params` are async, and the template enables `cacheComponents`. Caching opt-outs (plan section 19, item 11) will be verified against these docs in Phase 3.
10. **Supabase keys confirmed.** The local stack issues `sb_publishable_...` and `sb_secret_...` keys, matching section 3.
11. **Landing page links point at routes that arrive later.** The join form submits to `/join` (Phase 3) and "Sign in to present" links to `/app` (Phase 1). Both return 404 until then.
12. **Not yet created:** `docker-compose.yml` (Phase 4, with the worker), `scripts/loadtest.ts` (Phase 8), the environment variable startup check (Phase 1, when the variables are first read).

## 2026-12-08: Phase 1

1. **Owner answers.** The owner approved Phase 0 and the section 21 defaults without changes. The owner also asked for the project to live outside the rowing repository. A new repository could not be created from the build session (GitHub access is limited to the rowing repository), so the move is pending: see the Phase 1 review notes.
2. **Least privilege goes further than "members can do everything" in three places.** Section 7.3 sets the outer limit (only rows in your workspaces). Inside that limit:
   - `participants`, `responses` and `confusion_flags` are select and delete only for presenters. They are written only by the server with the secret key after validation, so a presenter cannot forge or alter answers.
   - `workspaces.plan` is not client writable (it will drive paid entitlements). Members cannot insert workspaces. Owners can rename and delete.
   - `workspace_members`, `usage_events` and conversion job status are read only from the client. Otherwise an editor could promote themselves, or a presenter could mark a job done.
3. **The anon role has no table or function privileges at all**, in addition to having no RLS policies. Postgres grants execute on new functions to PUBLIC by default and that cannot be switched off per schema, so every function is revoked from `public` and `anon` where it is created. The RLS test suite caught this: without the revoke, a visitor could call `is_workspace_member`.
4. **RLS helper functions** `is_workspace_owner`, `can_access_deck`, `can_access_session` and `can_access_session_item` sit alongside `is_workspace_member`, so child table policies stay one line and do not recurse.
5. **The profile and personal workspace are created when the `auth.users` row is created**, which is when the first magic link is requested, not when it is followed. This is the standard Supabase pattern and avoids a window where a signed in user has no workspace.
6. **Magic links use the token hash flow with a confirmation button.** The email links to `/auth/confirm?token_hash=...` on the app, and the presenter presses "Continue" to sign in. Two reasons: the link works when opened on a different device or browser from the one that requested it (the PKCE flow does not), and email security scanners that open links cannot use up the one-time token. This needs the custom email template in `supabase/templates/magic_link.html`, which must also be pasted into the hosted project's dashboard (see `RUNBOOK.md`).
7. **Extra columns and constraints beyond section 6:** `created_at` on every table, `not null` on columns the plan implies are required, check constraints on positions, join code format (`^[1-9][0-9]{5}$`), name lengths, and a check that slide session items are always `showing`. `sessions.deck_id` is nullable with `on delete set null` so past results survive a hard deck delete.
8. **No column for hidden (moderated) entries yet.** Section 9.3 excludes hidden entries but section 6 has nowhere to record them. It will be added by a migration in Phase 5 with the moderation feature.
9. **The proxy runs on presenter routes only** (`/app`, `/sign-in`, presenter API routes). Participant routes are excluded so that 300 phones polling never trigger a Supabase Auth check.
10. **Cache Components stays on** (the Next.js 16.5 template default). Anything that reads the session sits behind a Suspense boundary, as the bundled Next.js authentication guide describes.
11. **Database tests are a separate command.** `pnpm test` stays fast and needs no services. `pnpm test:db` runs the RLS suite against the local Supabase stack. CI runs both, plus Playwright.
12. **Deleting a user does not delete their personal workspace.** Account deletion is not in this build. Flagged so it is not forgotten: it needs a server action that removes workspaces the user solely owns.
13. **Dependencies added:** `@supabase/supabase-js` and `@supabase/ssr` (Supabase clients), `zod` (validation, per the plan), `server-only` (build time guard that keeps secret key modules out of client bundles).

## 2026-12-08: Phase 2

1. **Owner answers.** The owner approved Phase 1 and asked for the project to be built in a repository under the `ojasrj` GitHub account. The build session cannot see or create a repository there yet (the Claude GitHub App is not installed on that account and no repository was named), so work continues in `lectern/` on the rowing branch until one is available.
2. **Cache Components is now off**, reversing Phase 1 decision 10. With it on, Next.js validates in development that nothing reads the clock outside a request, and the Supabase auth client does so in the background after it is created. That produced an error overlay on every presenter page. Every page behind sign in and every live session route is per request anyway, so there was nothing to gain from partial prerendering. Without it, `GET` route handlers are dynamic by default, which also makes plan section 19 item 11 simpler to honour.
3. **A new question starts valid.** Adding a question saves it at once as "Untitled question" (with "Option 1" and "Option 2" for choice types). After that, edits are autosaved 600 ms after typing stops, but only when the item is valid. An invalid item keeps the presenter's text on screen, shows the reasons inline, is marked "Not saved" in the strip and the header, and the server keeps the last valid version. The API applies the same shared Zod validation and answers 422 whatever the client sends.
4. **Optimistic changes and rollback.** Adding, uploading, moving and deleting show at once and are sent to the server one at a time. If the server refuses a field save, the item returns to the last saved version. If it refuses a structural change, the list is reloaded from the server so the screen always matches the truth.
5. **Insert, delete and reorder are Postgres functions** (`deck_insert_item`, `deck_delete_item`, `deck_reorder_items`), each one transaction, each locking the deck row so concurrent edits run in turn. They are `security invoker`, so row level security decides who may call them on which deck. Reorder rejects any list that is not exactly the deck's item ids.
6. **Answer key rules.** Multiple choice allows one correct option, multiple select one or more, and either can have none (a poll). The explanation is stored inside the answer key, so it can only be entered once a correct option is ticked.
7. **Extra routes beyond section 9.1:** `POST /api/decks/{id}/slides` (direct image upload, section 12.4) and `GET /api/decks/{id}/items` (the editor's resynchronisation after a refused change).
8. **Direct image uploads are limited to 8 MB each**, below the 10 MB request body limit Next.js applies to requests that pass through the proxy. Larger PDF and PowerPoint files will upload straight to storage by signed URL in Phase 4, so that limit does not apply to them. Images are checked by magic bytes, re-encoded with `sharp` (which drops metadata), capped at 60 megapixels, and stored as a 1920 px WebP and a 320 px thumbnail.
9. **Storage.** The `originals` and `slides` buckets are private. Presenters can read, and so sign URLs for, only objects under their own workspace id. Nobody but the server (secret key) can write. Editor image URLs are signed for 24 hours when the page loads and are never stored.
10. **Deleting a slide item does not delete its image files.** Sessions will snapshot `image_path`, so a past session may still need the file. Orphaned files are left for the retention cleanup job in Phase 8.
11. **Cross-site request check.** Presenter API writes are refused when the `Origin` header names another site, in addition to the SameSite cookie protection.
12. **Entitlements exist from this phase** (`packages/shared/src/entitlements.ts`). Deck creation goes through `limit(workspace, "max_decks")` and image upload through `can(workspace, "slide_import")` and `limit(workspace, "max_upload_mb")`.
13. **Not in this phase:** the "Present" button on the deck list (Phase 3) and PDF or PowerPoint upload (Phase 4). The upload menu says which image formats it accepts.
14. **Dependency added:** `sharp` in the web app (image processing for direct slide upload, as the plan specifies).

## 2026-12-08: Phase 3

1. **Session rules live in the database.** `session_apply_action` takes the session row lock, checks `expected_version`, applies one action and bumps `state_version` in a single transaction. Two presses with the same version advance once: the second gets `stale` and the current state. `submit_response` checks session, participant, current item and item status under the same lock, so an answer cannot slip in as a question closes.
2. **An action that changes nothing does not bump the version** (for example Next on the last item). No broadcast is sent for it.
3. **A revealed question cannot be reopened.** Participants have seen the answer by then. Open is allowed from pending or closed only, reveal from open or closed only.
4. **One function builds what a participant sees.** `assembleParticipantState` is the only place that decides whether `answer_key` and `results` are sent, and it sends them only when the item is revealed. The database function behind it is granted to `service_role` only.
5. **`/api/s/{id}/version` needs no cookie.** It returns one number so it can be cached at the edge for one second and shared by every phone in the room. It reveals nothing but how often the presenter has acted. State and responses need the participant cookie.
6. **Broadcast is sent from the server over HTTP** (`httpSend`) on a public channel `session-{id}`, carrying only `{ v }`. Clients treat it as a prompt to refetch, wait 0 to 300 ms first, and ignore versions they already have. With the socket down they poll the version every 3 seconds, and every 20 seconds as a safety net when it is up.
7. **Join codes are 6 digits, unique among sessions that have not ended**, generated server side with a retry on clash. A code can be reused after its session ends, so the participant cookie (not the code) decides which session a phone is in.
8. **Joining again on the same device resumes the same participant.** The cookie is `p_{sessionId}`, httpOnly, SameSite=Lax, signed with HS256 and valid for 24 hours.
9. **Signed slide URLs are regenerated on demand** when a state request finds one within an hour of expiry, rather than by a timer.
10. **Route groups split the presenter area**: `(main)` has the app header, `(bare)` holds the projector view with no chrome. URLs are unchanged.
11. **Present button stays in place in the editor** and is disabled while changes are saving, so the header does not shift.
12. **Deferred, as the plan orders them:** participant and results views for word cloud, free text and rating (Phase 5; the server already validates and stores them); the name prompt is wired but named mode has no presenter setting yet (Phase 6); rate limiting on join and responses (Phase 8); student-paced mode (Phase 6).
13. **Dependencies:** `jose` (participant JWT, named in the plan), `qrcode` with `@types/qrcode` (QR matrix for the join badge, drawn as our own SVG).
14. **Repository.** The owner asked for the project to live in `ojasrj/lecturn`. The GitHub account connected to the build session has no push access to that repository, so the move is still waiting. Work continues in `lectern/` on the rowing branch.

## Open questions for the owner (plan section 21)

All six defaults were approved by the owner on 2026-12-08.

| #   | Question                                | Default in use                                                      | Answer           |
| --- | --------------------------------------- | ------------------------------------------------------------------- | ---------------- |
| 1   | Product name and domain                 | "Lectern", behind `APP_NAME` in `packages/shared`                   | Default approved |
| 2   | Supabase plan for launch                | Free for development, Pro before any session above 150 participants | Default approved |
| 3   | Worker host                             | Fly.io, London                                                      | Default approved |
| 4   | Presenter sign in methods               | Email magic link only                                               | Default approved |
| 5   | Default data retention                  | 12 months after a session ends                                      | Default approved |
| 6   | Optional nickname in anonymous sessions | No                                                                  | Default approved |
