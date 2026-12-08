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

## 2026-12-08: Phase 4

1. **Two kinds of failure.** A problem with the file (damaged, mislabelled, password protected, too many pages, too slow to convert, deck full) fails the job at once with a plain message and is not retried, because it would fail the same way again. A fault on our side (storage, database, LibreOffice not starting) puts the job back in the queue until its three attempts are used, then fails it with a general message. The plan says only "on any error, mark failed". The presenter never sees tool output or paths: those go to the worker log.
2. **A dead worker's job is claimed again after ten minutes, up to three attempts.** On the fourth look the job is failed by `claim_conversion_job` itself. The worker also refreshes the lock every ten pages, so a long conversion is not mistaken for an abandoned one.
3. **Every queue call carries the attempt number.** If a slow worker wakes up after its job was claimed again, its completion or failure report is ignored. Completing a job twice adds nothing.
4. **Finishing a job is one database function** (`complete_conversion_job`): lock the deck, check the 300 item limit, shift later items, insert the slides, mark the job done. The insert position is clamped to the deck's length at that moment, since the deck may have changed while the file converted.
5. **Speaker notes come from the notes body placeholder only**, not every text node on the notes page as the plan words it. The notes page also holds the slide number, date and footer, which would otherwise be read aloud as notes. Slide order comes from `p:sldIdLst` in `presentation.xml`, with the rels file used to find each part.
6. **Notes are attached only when the visible slide count equals the PDF page count.** Anything unexpected in the file (a missing part, unreadable XML) means no notes at all, and a line in the log.
7. **Type checks.** PDF by its header, `.ppt` by the OLE header plus the PowerPoint stream name, `.pptx` and `.odp` by listing the zip. A zip that cannot be listed is passed to LibreOffice, which reports it as damaged. That is why the cut-off PowerPoint fixture gets the "could not open" message, not the "does not match its name" one.
8. **LibreOffice exits with 0 when it cannot load a file**, so success is judged by whether a PDF was produced.
9. **Slides are trimmed by a pixel or two** where Poppler rounds the height up, so a 16:9 slide is 1920 by 1080, not 1081.
10. **Upload paths are chosen by the server**: `{workspace}/{deck}/uploads/{uuid}.{kind}`. The presenter's file name is stored for display and to tell the kind, and never becomes part of a path or a command line. A job can only be created for a path of exactly that shape for that deck, whose object exists in storage and is within the size limit.
11. **The browser uploads straight to storage** with a signed upload URL (plan section 4), so files up to 60 MB do not pass through the web app. The URL allows one upload to one path. Nothing is converted until the presenter's own request creates the job, under row level security.
12. **At most three files converting per deck at a time.** A placeholder in the strip shows upload progress, then "Waiting to convert", then "Converting". It survives a page reload. The editor polls every 2 seconds.
13. **Reloading the item list no longer discards unsaved edits.** When new slides arrive, items the presenter is in the middle of editing keep their local version.
14. **The strip shows a slide's own text** when it has any, in place of "Slide 7", so slides can be found in a long deck.
15. **The animation notice is shown once per browser**, the first time a presentation file (not a PDF) is uploaded.
16. **Keynote files are refused in the browser** with instructions to export to PDF.
17. **`scripts/convert-local.ts`** converts one file without storage or the database. It is used to time the worker inside its container and to look into a file a presenter reports.
18. **Performance.** The 50 slide fixture converts in about 14 seconds under a 1 CPU, 1 GB control group, with a peak of about 170 MB. The fixture is text only: decks full of photographs will be slower, and the 90 second target should be checked again with real lecture decks.
19. **The Docker image could not be built in the build session**, which cannot reach the Debian package mirrors. The Dockerfile follows section 12.2 and CI now builds it, checks it does not run as root, and runs the 50 slide timing inside it with 1 vCPU and 1 GB. Until that job has run once, treat the image as unproven.
20. **The worker runs its TypeScript directly with `tsx`** rather than from a compiled build, because the shared package is consumed as source.
21. **Original files are kept** after conversion. Removing them is part of the retention job in Phase 8.
22. **Dependencies added to the worker:** `@supabase/supabase-js` (queue and storage), `sharp` (WebP and thumbnails, per the plan), `fflate` (reading the zip container of `.pptx` and `.odp`), `fast-xml-parser` (PowerPoint XML).

## 2026-12-08: Phase 5

Question types: multiple select, rating, word cloud and free text, with moderation.

- **Two columns added to the data model.** `responses.hidden` marks a free text answer the presenter has hidden, and `session_items.hidden_words` lists the word cloud words hidden for that question. The plan asks for moderation but names no columns for it.
- **Moderation is a database function.** `moderate_entry` checks that the caller can access the session, makes the change and raises `state_version`, so every screen refetches through the normal sync path.
- **Only the console sees hidden entries.** The results endpoint returns them when called with `?view=console`, which needs a signed-in workspace member. The projector and participants never receive hidden text.
- **Word cloud entries are stored normalised** (trimmed, lower case, single spaces), with one vote per participant per word. The cloud is laid out with CSS and has a ranked list beside it for screen readers. No layout library was added.
- **The profanity filter is a short built-in list** that also catches common letter swaps. It is a first line only. Moderation by the presenter is the backstop.
- **Aggregates are capped.** A word cloud returns its top 60 words and free text its newest 200 answers.
- **Projector colours.** The projector is white on black, so `globals.css` has an `on-dark` set of tokens. The automated accessibility check found the contrast failures this fixes.
- **Next.js dev badge turned off** (`devIndicators: false`). It sat over the bottom left of the console and took clicks meant for a checkbox.
- **New dependency:** `@axe-core/playwright` (development only), for automated accessibility checks of the results views, which the phase's acceptance criteria ask for.
- **Test deadline.** The browser test allows 5 seconds for a moderation change to reach the projector. It normally arrives in well under 2, but two browser projects running in parallel on a small machine made a 2 second deadline fail once.

## 2026-12-08: Phase 6

Student-paced mode and named identity.

- **Session options.** `create_session` takes the mode, the identity mode and `instant_feedback`. The editor has a "Session options" button beside "Present". "Present" still starts a presenter-paced session with the deck's defaults, in one click.
- **Student-paced rules live in the database.** Starting opens every question at once. The presenter can only start and end: other actions are refused. Ending closes every question, which locks all answers. `submit_response` enforces the rest.
- **One column added:** `participants.finished_at`. The plan asks for a confirmation at the end, so finishing is recorded and locks that participant's answers. The grid shows who has finished.
- **When the answer key leaves the server in this mode.** After the session ends, or, with `instant_feedback` on, for a question that participant has already answered. Whether an answer was right counts as answer key data and follows the same rule. `assemblePacedState` is the one place that decides, and has tests for each case.
- **With instant feedback an answer is final.** The reply to an answer carries the key, so a later change is refused. Otherwise anyone could answer, read the key and correct themselves.
- **Nothing about the deck is sent before the start.** The paced endpoint returns no items while the session is in the lobby.
- **Names.** In an anonymous session no name is asked for, and none is stored even if a request sends one. The progress grid labels people "Participant 1", "Participant 2" in joining order. It returns names only for a named session.
- **`paced_position` records where a participant last answered,** so a reload carries on from there.
- **The projector** keeps showing how to join during a student-paced session, as there is no shared item to show.
- **Plan check.** Creating a student-paced session goes through `can(workspace, "student_paced_mode")`.

## 2026-12-08: Phase 7

After the session: report, CSV export, "I'm lost", scroll back, review pack and deletion.

- **Report numbers come from one database function,** `session_report`, read as the signed in presenter so row level security applies. The plan check happens on the server: parts a plan does not include are removed from the data, not just hidden on the page.
- **Participation rate** is the share of participants who answered at least one question. Each question also shows how many answered it and, when it has a right answer, how many were correct.
- **CSV.** UTF-8 with a byte order mark and CRLF line ends, one row for each response. In an anonymous session people are "Participant 1", "Participant 2" in joining order. A cell of participant text that starts with `=`, `+`, `-` or `@` gets a leading apostrophe, so a spreadsheet does not run it as a formula.
- **"I'm lost" does not raise `state_version`.** The console reads the count in its normal results poll. Raising the version would make every phone refetch each time one person tapped. The request names no slide: the server uses the one being shown. The presenter sees a count, never who.
- **Scroll back** returns slides only, up to the furthest position reached, and nothing once the session has ended (the review pack takes over).
- **Review pack.** `/r/{sessionId}` shows the visitor's own pack. The participant comes from the cookie, or from a review link token: there is no participant id in any URL or request, so there is no way to ask for someone else's. The pack is refused until the session has ended.
- **Review link (one endpoint beyond the plan's table).** `POST /api/s/{id}/review-link` issues a link for use after the 24 hour cookie has gone, using the plan's `review_token_hash` column. Only the SHA-256 hash is stored. The token sits in the URL fragment, which browsers do not send to servers or in referrer headers, and the page passes it in a header. A link cannot be used to issue another link.
- **Deleting a session** uses `delete_session`, which checks access and then deletes the session. Foreign keys cascade to its items, participants, responses and flags. Usage events are kept for metering but lose their `session_id`, so no row refers to the session afterwards. Slide image files belong to the deck and are not touched.
- **Recent sessions** are listed under the decks on `/app`, with links to the console or report and a delete button.

## 2026-12-08: Phase 8

Hardening and deployment.

### Decisions

- **Rate limits are counted in Postgres** (`rate_limits`, fixed one minute windows), so every instance of the web app shares the same counts. No new service and no new dependency.
- **Wrong join codes: 30 a minute for each network.** Once a network has used them up, every join attempt from it is refused until the minute ends, including one with a correct code. Refusing only the wrong ones would not stop guessing, because the right guess would still get through. Correct codes are never counted, so a whole lecture theatre joining from one address is not slowed. The cost is that one person hammering wrong codes can hold up joins from their own network for up to a minute. People already in the session are not affected.
- **Answers: 20 a minute for each participant.** Never by IP address.
- **No IP address is stored.** The rate limit key is an HMAC of the address with a server secret, kept for about a day.
- **If the rate limit counter cannot be reached, the request is allowed.** A fault in rate limiting must not stop a lecture.
- **Retention.** `workspaces.retention_months` (1 to 36 months from the settings page, 12 by default). The cleanup deletes participants, and with them their answers and flags, once that long has passed since the session ended. The session, its slides and its questions stay, marked with `participant_data_deleted_at`.
- **The scheduled cleanup runs in the worker,** once a day, and not as a database cron job. The worker is already a long-running process with the secret key, and the cleanup also has to remove files, which needs the storage API. With several workers, set `MAINTENANCE=off` on all but one.
- **The cleanup also ends abandoned sessions:** live for more than 24 hours, or waiting in the lobby for more than 7 days. That frees their join codes.
- **Stored files.** Uploaded originals are removed 7 days after their conversion finished. Slide images that no deck item and no past session points to are removed once they are a day old. This closes the two items left open in Phases 2 and 4.
- **Deleting an account** (settings page) removes the workspace, every file in it, every session and answer, and the sign in. The plan asks that a workspace owner can delete the workspace. Each presenter has exactly one workspace until teams exist, so the two are done together.
- **Security headers** on every response: no framing by other sites, no content type sniffing, a strict referrer policy, HSTS, and no camera, microphone or location.
- **One secret key client for each server process,** instead of one for each request. See `LOADTEST.md`.
- **Lighthouse was run once by hand,** not added as a dependency: `npx lighthouse` against the production build, mobile form factor. Join page 100 and participant view (a question open) 100 for accessibility. The axe checks in the browser tests run on every change.
- **Load test.** All section 18.1 targets pass on the local stack. Results and limits are in `LOADTEST.md`.
- **No new dependencies in this phase.** The load test runs on Node's built-in TypeScript support.

### Security review against section 7

Each rule was checked in the code, not from memory. Where a test proves it, the test is named.

| Rule                                                 | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Participants never talk to the database           | Holds. Participant pages call only `/api/join` and `/api/s/*`. The only browser use of Supabase is the realtime socket in `use-session-sync.ts`.                                                                                                                                                                                                                                                                                        |
| 2. Row level security everywhere, nothing for `anon` | Holds. `rls.test.ts` reads zero rows from every table with the publishable key. `hardening.test.ts` covers the new `rate_limits` table and the new functions.                                                                                                                                                                                                                                                                           |
| 3. Presenter access by row level security            | Holds. `rls.test.ts` (presenter A against presenter B), plus the report, export, progress and delete checks in `after-session.spec.ts` and the database tests. Functions that run as definer (`moderate_entry`, `delete_session`) check access first.                                                                                                                                                                                   |
| 4. Answer key never reaches a participant early      | Holds. Two functions decide: `assembleParticipantState` (revealed items only) and `assemblePacedState` (after the end, or an answered question with instant feedback). Both have unit tests for every case, and the browser tests search the raw payloads for the key and the explanation. The review pack is refused until the session has ended.                                                                                      |
| 5. Participant identity                              | Holds. HS256 token in an httpOnly, SameSite=Lax cookie `p_{sessionId}`, 24 hours, checked against the session in the URL. `participant-token.test.ts`.                                                                                                                                                                                                                                                                                  |
| 6. Every response validated on the server            | Holds. Shape and option ids in `validateResponse`, session and item state inside `submit_response` with the rows locked.                                                                                                                                                                                                                                                                                                                |
| 7. Realtime messages untrusted                       | Holds. A message only triggers a refetch. Nothing from a payload is rendered. `session-sync.test.ts`.                                                                                                                                                                                                                                                                                                                                   |
| 8. Slide images private                              | Holds. Both buckets are private. Signed URLs last 24 hours, are cached on `session_items`, and are renewed within an hour of expiry, including for scroll back and review packs.                                                                                                                                                                                                                                                        |
| 9. Uploads untrusted                                 | **One gap found and fixed.** Magic bytes, size and page limits, a per-job profile, a hard timeout and a non-root user were all in place. Macros were not disabled explicitly: the worker relied on headless LibreOffice not running them. Each job's profile now sets `DisableMacrosExecution` and the highest macro security level before LibreOffice starts, and a conversion test checks the settings are still in force afterwards. |
| 10. Rate limiting tolerant of shared addresses       | Done in this phase, as above. `hardening.spec.ts` shows 40 people joining from one address while another address is blocked for guessing.                                                                                                                                                                                                                                                                                               |
| 11. Free text as text only                           | Holds. There is no `dangerouslySetInnerHTML` or `innerHTML` anywhere in the app. The CSV export also guards against spreadsheet formulas.                                                                                                                                                                                                                                                                                               |

Also checked: the secret key is only read in files marked `server-only` (`secret-boundary.test.ts`); cookie authenticated writes check the request's origin; a review link token is stored only as a hash and cannot be used to issue another link.

Known limits, accepted for now:

- The network address comes from `x-real-ip` or `x-forwarded-for`. On Vercel the platform sets these. Behind a different proxy, make sure it overwrites them, or a client could dodge the join guess limit by sending its own header.
- There is no full Content Security Policy for scripts. Next.js needs a nonce for that, which would force every page to render on demand. `frame-ancestors` is set.
- The profanity filter is a short list. Moderation by the presenter is the real control.

### Not done, and why

- **Deployment.** This build was made in a sandbox with no access to Vercel, Supabase cloud or Fly.io. The configuration and the runbook are written, but nothing has been deployed.
- **The real phone test on mobile data** needs the deployed environment, so it has not been done.
- **The worker's container image** cannot be built in the sandbox (its package mirrors are blocked). The CI job `worker-image` builds it and runs the 50 slide timing.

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
