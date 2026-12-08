# Build Plan: Interactive Lecture Platform (working name "Lectern")

A live audience response platform in the style of Mentimeter and Socrative, where uploaded lecture slides and interactive questions live in one ordered deck and are shown inline on every device.

This document is the single source of truth for the build. It is written for an AI coding agent (Claude Code) working in a fresh repository with a human owner reviewing at the end of each phase.

---

## 1. Product summary

### 1.1 What we are building

- A presenter uploads a PDF or PowerPoint file. Each page becomes a slide item.
- The presenter inserts question items (multiple choice, word cloud, free text, rating) between slides in a web editor.
- The presenter starts a session. Participants join on their phones with a 6-digit code or QR code. No participant account is needed.
- The presenter advances through the deck with one control. Every device shows the current item: a slide image, or a question with an answer interface.
- Results appear live on the presenter console and the projector view.
- Two pacing modes: presenter-paced (Mentimeter style) and student-paced (Socrative style).
- After the session: a report for the presenter and a personal review pack for each participant.

### 1.2 The one design decision that matters most

Slides and questions are the same kind of thing. A deck is an ordered list of `items`. Each item has a `type` (`slide`, `mcq`, `multi`, `word_cloud`, `free_text`, `rating`). A session holds one pointer (`current_position`). Every client renders whatever item the pointer references. Do not build slides and questions as separate systems.

### 1.3 Explicitly out of scope for this build

- Payments and billing UI (entitlement hooks only, see section 13)
- Single sign-on and VLE or LMS integration (Canvas, Moodle, LTI)
- Native mobile apps
- Editing slide content (slides are images)
- Video or audio inside slides

---

## 2. Working agreements for the coding agent

1. **Work one phase at a time**, in the order given in section 16. Do not start a phase until the previous phase's acceptance criteria all pass.
2. **Stop at the end of every phase.** Summarise what was built, list any deviations from this plan, and wait for the owner's approval.
3. **Commit at least once per completed task**, with messages in the form `phase-N: short description`.
4. **Check current documentation before using any framework API.** Next.js, Supabase and their client libraries change often. Do not rely on remembered API shapes. In particular verify: Next.js route handler and async `params` conventions, the current name and location of the request interception file (middleware or proxy), the `@supabase/ssr` setup for the App Router, and Supabase Realtime Broadcast usage.
5. **Record decisions.** Keep `docs/DECISIONS.md`. Whenever you deviate from this plan or resolve an ambiguity, add a dated entry with the reason.
6. **Never weaken the security model in section 7 to make something work.** If a requirement seems to conflict with it, stop and ask.
7. **Write tests alongside the code**, not at the end. Section 17 lists the minimum coverage.
8. **TypeScript strict mode everywhere.** No `any` unless justified in a comment.
9. **Copy style:** UK English, plain language, sentence case for headings and buttons. Do not use em dashes in UI copy, comments or documentation.
10. **Do not add dependencies casually.** Each new dependency needs a one-line justification in the commit message.

---

## 3. Stack

| Concern           | Choice                                                       | Notes                                                                        |
| ----------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Web app           | Next.js (latest stable major, App Router), React, TypeScript | Version 16.x at the time of writing. Use `create-next-app@latest`.           |
| Styling           | Tailwind CSS, shadcn/ui components                           | Keep a small design token set in one file.                                   |
| Database          | Supabase Postgres                                            | Region: London (eu-west-2) for UK data residency.                            |
| Auth              | Supabase Auth for presenters only                            | Email magic link first. Google sign-in optional later.                       |
| File storage      | Supabase Storage                                             | Two private buckets: `originals`, `slides`.                                  |
| Realtime          | Supabase Realtime, Broadcast only                            | Used as an invalidation signal, never as the source of truth. See section 8. |
| Conversion worker | Node.js service in Docker with LibreOffice and Poppler       | Deployed separately (Fly.io or Railway).                                     |
| Validation        | Zod                                                          | Schemas shared between web and worker.                                       |
| Tests             | Vitest (unit), Playwright (end to end)                       |                                                                              |
| Package manager   | pnpm workspaces                                              | Monorepo, see section 14.                                                    |
| Hosting           | Vercel (web), Supabase (data), Fly.io or Railway (worker)    |                                                                              |

**Supabase API keys:** use the newer publishable key (`sb_publishable_...`) in the browser and a secret key (`sb_secret_...`) on servers. The legacy `anon` and `service_role` keys are being retired. Confirm current naming in the Supabase docs before wiring environment variables.

**Supabase Realtime limits to design around:** the Free plan allows 200 concurrent connections and Pro allows 500 (10,000 with the spend cap removed). A 300 seat lecture exceeds the Free plan. The sync protocol in section 8 must therefore keep working, by polling, for any client that cannot hold a socket.

---

## 4. Architecture overview

```
                +---------------------------+
                |        Next.js app        |
 Presenter ---> |  pages + route handlers   | <--- Participants (phones)
 (console,      |  (all writes go through   |      join by code, no account
  projector)    |   server route handlers)  |
                +-------------+-------------+
                              |
              secret key      |      publishable key (browser, Realtime only)
                              v
        +---------------------------------------------+
        |                  Supabase                    |
        |  Postgres (RLS on every table)               |
        |  Auth (presenters)                           |
        |  Storage: originals/, slides/ (private)      |
        |  Realtime Broadcast: channel session-{id}    |
        +----------------------+----------------------+
                               ^
                               | claims jobs, uploads images
                    +----------+-----------+
                    |  Conversion worker   |
                    |  LibreOffice, Poppler|
                    +----------------------+
```

Key flows:

1. **Upload:** browser uploads the original file directly to Storage using a signed upload URL, then the server creates a `conversion_jobs` row. The worker claims it, converts it, writes `items` rows.
2. **Live session:** presenter action hits a route handler, which runs one Postgres function that updates state and increments `state_version`, then broadcasts `{ v }` on the session channel. Clients that receive it fetch the new state from the server.
3. **Answering:** participant POSTs a response to a route handler, which validates it against session state and upserts it.
4. **Results:** only the presenter console and projector poll the aggregated results endpoint (about once a second while a question is open).

---

## 5. Core concepts and state machine

### 5.1 Entities

- **Workspace:** the tenant. Every deck and session belongs to one. A personal workspace is created for each new presenter.
- **Deck:** an ordered list of items, editable.
- **Item:** a slide or a question inside a deck.
- **Session:** one live run of a deck. Created by copying the deck's items into `session_items` (a snapshot), so later edits to the deck never alter past results.
- **Participant:** an anonymous or named person in one session.
- **Response:** one participant's answer to one session item.

### 5.2 Session status

`lobby` -> `live` -> `ended`

- `lobby`: join code is active, participants see a waiting screen.
- `live`: the pointer is on an item.
- `ended`: no further responses. Review packs and reports become available. The join code is released for reuse.

### 5.3 Item status (stored per `session_items` row)

- Slide items: always `showing`.
- Question items: `pending` -> `open` -> `closed` -> `revealed`.
  - `open`: responses accepted.
  - `closed`: responses rejected, results visible to the presenter only.
  - `revealed`: the correct answer and explanation (if any) and aggregated results are sent to participants.

When the presenter navigates to a question item in `pending` it becomes `open` automatically (deck setting `auto_open`, default true). Navigating back to an item restores its stored status. The presenter can reopen a closed item.

### 5.4 Presenter actions

`start`, `next`, `prev`, `goto { position }`, `open`, `close`, `reveal`, `toggle_results_on_screen`, `end`.

Every action:

1. Carries `expected_version`.
2. Runs inside a single Postgres function `session_apply_action(...)` that checks the caller owns the session, checks `state_version = expected_version`, applies the change, and sets `state_version = state_version + 1`.
3. Returns the new presenter state. On version mismatch it returns the current state with a `stale: true` flag and applies nothing. This makes double clicks and clicker bounce harmless.

---

## 6. Data model

All tables have `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()` unless stated. Use SQL migrations in `supabase/migrations`. Enable Row Level Security on every table in the same migration that creates it.

```sql
-- Tenancy
workspaces (id, name, plan text not null default 'free', created_at)
workspace_members (workspace_id fk, user_id fk auth.users, role text check in ('owner','editor'),
                   primary key (workspace_id, user_id))
profiles (id uuid pk references auth.users, display_name text, created_at)

-- Authoring
decks (id, workspace_id fk, title, created_by fk auth.users,
       settings jsonb not null default '{}',   -- auto_open, default identity mode, etc
       updated_at, archived_at)

items (id, deck_id fk on delete cascade,
       position int not null,                   -- dense 0..n-1, rewritten on reorder
       type text check in ('slide','mcq','multi','word_cloud','free_text','rating'),
       content jsonb not null default '{}',     -- PUBLIC: prompt, options, labels
       answer_key jsonb,                        -- PRIVATE: correct ids, explanation
       settings jsonb not null default '{}',    -- per item: allow_change, max_entries, etc
       image_path text, thumb_path text,        -- slides only, paths in the slides bucket
       width int, height int,
       extracted_text text,                     -- slide text for alt text and search
       speaker_notes text,
       source_job_id uuid,
       unique (deck_id, position) deferrable initially deferred)

conversion_jobs (id, deck_id fk, workspace_id fk, created_by,
       original_path text not null, original_name text, mime text, size_bytes bigint,
       insert_at_position int,                  -- where converted slides go
       status text check in ('queued','processing','done','failed') default 'queued',
       attempts int default 0, locked_at timestamptz, error text,
       page_count int, finished_at timestamptz)

-- Live
sessions (id, workspace_id fk, deck_id fk, created_by,
       title text,
       join_code text not null,
       mode text check in ('presenter_paced','student_paced') default 'presenter_paced',
       identity_mode text check in ('anonymous','named') default 'anonymous',
       status text check in ('lobby','live','ended') default 'lobby',
       current_position int not null default 0,
       max_position_reached int not null default 0,
       results_on_screen boolean not null default true,
       state_version int not null default 0,
       settings jsonb not null default '{}',    -- allow_scroll_back, instant_feedback, etc
       started_at, ended_at)
-- A join code must be unique among sessions that have not ended:
create unique index sessions_active_code on sessions (join_code) where status <> 'ended';

session_items (id, session_id fk on delete cascade, position int,
       source_item_id uuid,
       type, content, answer_key, settings,     -- copied from items at session start
       image_path, thumb_path, width, height, extracted_text, speaker_notes,
       image_url text, image_url_expires_at timestamptz,  -- cached signed URL
       status text check in ('showing','pending','open','closed','revealed'),
       opened_at, closed_at,
       unique (session_id, position))

participants (id, session_id fk on delete cascade,
       display_name text,
       review_token_hash text,                  -- for the review pack link
       paced_position int not null default 0,   -- student-paced only
       joined_at, last_seen_at)

responses (id, session_id fk, session_item_id fk, participant_id fk,
       payload jsonb not null,
       is_correct boolean,                      -- null when the item has no answer key
       updated_at,
       unique (session_item_id, participant_id))

confusion_flags (session_item_id fk, participant_id fk, created_at,
       primary key (session_item_id, participant_id))

-- Metering hook (written now, billed later)
usage_events (id, workspace_id fk, kind text, quantity int default 1, meta jsonb, created_at)
```

Indexes: `responses (session_item_id)`, `participants (session_id)`, `items (deck_id, position)`, `conversion_jobs (status, created_at)`.

### 6.1 Content shapes (Zod schemas live in `packages/shared`)

```ts
// mcq and multi
content:    { prompt: string, options: { id: string, text: string }[] }   // 2 to 8 options
answer_key: { correct_option_ids: string[], explanation?: string } | null
payload:    { option_ids: string[] }                                        // mcq: exactly one

// word_cloud
content:    { prompt: string }
settings:   { max_entries: number /* 1 to 5, default 3 */, profanity_filter: boolean }
payload:    { entries: string[] }      // each trimmed, lowercased for grouping, max 25 chars

// free_text
content:    { prompt: string }
payload:    { text: string }           // max 500 chars

// rating
content:    { prompt: string, min: 1, max: 5 | 10, min_label?: string, max_label?: string }
payload:    { value: number }

// slide
content:    { title?: string }         // image fields live in columns
```

---

## 7. Security model (do not weaken)

1. **Participants never talk to the database directly.** Every participant read and write goes through a Next.js route handler that uses the secret key server side.
2. **RLS is enabled on every table with no policies for the `anon` role.** The publishable key in the browser therefore reads nothing from Postgres. It exists in the participant browser only to open a Realtime socket.
3. **Presenter access is by RLS:** an `authenticated` user can select, insert, update and delete rows only where the row's workspace is one they are a member of. Write a helper `is_workspace_member(workspace_id)` as a `security definer` SQL function and use it in policies. For child tables without a `workspace_id` column, join through the parent.
4. **The answer key never reaches a participant device before reveal.** `answer_key` is a separate column and is only included in participant state when the item status is `revealed`, or in the response to a student-paced answer when `instant_feedback` is on. Add a test that fetches participant state for an open question and asserts the key is absent.
5. **Participant identity** is a signed token in an httpOnly, SameSite=Lax cookie named `p_{sessionId}`. It is a JWT (HS256, `PARTICIPANT_TOKEN_SECRET`, 24 hour expiry) containing `participant_id` and `session_id`. Use the `jose` library.
6. **Server side validation of every response:** session is `live`; the item belongs to the session; in presenter-paced mode the item is the current item and its status is `open`; the payload passes the Zod schema for the item type; option ids exist on the item.
7. **Realtime messages are untrusted.** The session channel is public, so a participant could broadcast a fake message. Clients must treat any message purely as a prompt to refetch state from the server. Never render data taken from a broadcast payload.
8. **Slide images are private.** The `slides` bucket is private. Signed URLs (24 hour expiry) are generated in one batch when a session starts and cached on `session_items`. Regenerate when within 1 hour of expiry.
9. **Uploads are untrusted files.** Check type by magic bytes, not extension. Enforce size and page limits. The worker runs LibreOffice as a non-root user, with a per-job profile directory, a hard timeout, and macros disabled.
10. **Rate limiting must tolerate shared IP addresses.** A lecture theatre on university Wi-Fi can present hundreds of users from one IP. Do not rate limit joins or responses tightly by IP. Limit failed join code guesses (30 per minute per IP), and limit responses per participant token (for example 20 per minute).
11. **Free text is rendered as text only.** Never render participant input as HTML.

---

## 8. Realtime sync protocol

Principle: **the database is the only source of truth, and `state_version` is the clock.** Realtime exists only to tell clients that the version changed.

### 8.1 Channel

- Name: `session-{sessionId}` (public Broadcast channel).
- Single event: `v` with payload `{ v: number }`.
- Sent by the server after each successful presenter action, using the Supabase server client's HTTP broadcast (no persistent server socket needed). Confirm the current method in the Supabase Realtime docs.

### 8.2 Participant client behaviour

1. After joining, fetch full state from `GET /api/s/{sessionId}/state`.
2. Subscribe to the channel. On any message, wait a random 0 to 300 ms (to spread load), then refetch state. Ignore the payload contents apart from using `v` to skip a fetch when `v` is not greater than the version already held.
3. If the socket is not in a subscribed state, poll `GET /api/s/{sessionId}/version` every 3 seconds and refetch state when it changes.
4. Even when subscribed, poll the version endpoint every 20 seconds as a safety net.
5. On tab focus or network reconnect, refetch state immediately.

The `version` endpoint returns only `{ v }` and sets `Cache-Control: public, s-maxage=1` so the CDN absorbs polling load.

### 8.3 Participant state shape

```jsonc
{
  "v": 42,
  "session": { "id": "...", "title": "...", "status": "live", "mode": "presenter_paced",
               "identity_mode": "anonymous", "allow_scroll_back": true },
  "position": 7, "total": 34,
  "item": {
    "id": "...", "type": "mcq", "status": "open",
    "content": { "prompt": "...", "options": [ ... ] },
    "image_url": null, "alt_text": null,
    "my_response": { "option_ids": ["b"] },      // null if none
    "answer_key": null,                           // present only when status is revealed
    "results": null,                              // present only when status is revealed
    "flagged_lost": false
  },
  "preload": ["https://...signed-url-of-next-slide"]   // only when the next item is a slide
}
```

### 8.4 Presenter and projector behaviour

- Presenter console and projector fetch `GET /api/sessions/{id}/presenter-state` (authenticated, includes answer keys, speaker notes, next item preview, participant count).
- They also subscribe to the channel so the projector window follows the console.
- While the current item is a question with status `open` or `closed`, they poll `GET /api/sessions/{id}/results?item={sessionItemId}` every 1 second. The endpoint returns an `ETag` based on response count and latest `updated_at`, and returns 304 when unchanged.

### 8.5 Why this design

- Late joiners, reconnects, and spoofed messages are all handled by the same code path: fetch the truth.
- It works on serverless hosting with no long-lived server process.
- If Realtime is unavailable or the connection cap is hit, the session degrades to roughly 3 second latency instead of failing.

---

## 9. API surface (Next.js route handlers)

All handlers validate input with Zod and return JSON errors as `{ error: { code, message } }`.

### 9.1 Presenter (requires Supabase Auth session and workspace membership)

| Method and path                          | Purpose                                                          |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `POST /api/decks`                        | Create deck                                                      |
| `PATCH /api/decks/{id}`                  | Rename, update settings                                          |
| `DELETE /api/decks/{id}`                 | Archive                                                          |
| `POST /api/decks/{id}/items`             | Create a question item at a position                             |
| `PATCH /api/items/{id}`                  | Edit item content, answer key, settings                          |
| `DELETE /api/items/{id}`                 | Delete and close the gap in positions                            |
| `POST /api/decks/{id}/reorder`           | Body: ordered array of item ids. One transaction.                |
| `POST /api/decks/{id}/uploads`           | Returns a signed upload URL for the `originals` bucket           |
| `POST /api/decks/{id}/conversions`       | Body: uploaded path, insert position. Creates a job.             |
| `GET /api/conversions/{id}`              | Job status for the editor to poll                                |
| `POST /api/decks/{id}/sessions`          | Create a session (snapshot items, allocate join code, sign URLs) |
| `POST /api/sessions/{id}/actions`        | Presenter actions (section 5.4)                                  |
| `GET /api/sessions/{id}/presenter-state` | Full state for console and projector                             |
| `GET /api/sessions/{id}/results?item=`   | Aggregated results for one item                                  |
| `GET /api/sessions/{id}/progress`        | Student-paced grid: participants by items                        |
| `POST /api/sessions/{id}/moderate`       | Hide a free text or word cloud entry                             |
| `GET /api/sessions/{id}/report`          | Report data                                                      |
| `GET /api/sessions/{id}/export.csv`      | CSV export of responses                                          |
| `DELETE /api/sessions/{id}`              | Delete a session and all participant data                        |

### 9.2 Participant (requires participant cookie except `join`)

| Method and path                     | Purpose                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POST /api/join`                    | Body: `code`, optional `display_name`. Creates or resumes a participant, sets cookie, returns `sessionId`. |
| `GET /api/s/{sessionId}/state`      | Participant state (section 8.3)                                                                            |
| `GET /api/s/{sessionId}/version`    | `{ v }`, CDN cacheable for 1 second                                                                        |
| `POST /api/s/{sessionId}/responses` | Body: `session_item_id`, `payload`. Upsert.                                                                |
| `POST /api/s/{sessionId}/lost`      | Toggle the "I'm lost" flag for the current slide                                                           |
| `GET /api/s/{sessionId}/history`    | Slides at positions up to `max_position_reached` (scroll back)                                             |
| `GET /api/s/{sessionId}/paced`      | Student-paced: all items without answer keys, plus own responses                                           |
| `GET /api/s/{sessionId}/review`     | After the session ends: items, own responses, answer keys                                                  |

### 9.3 Results aggregation

Implement a Postgres function `item_results(session_item_id uuid) returns jsonb`:

- `mcq`, `multi`: `{ total, counts: { [option_id]: n } }`
- `rating`: `{ total, mean, counts: { [value]: n } }`
- `word_cloud`: `{ total, words: [{ text, n }] }` grouped on the normalised entry, top 60, hidden entries excluded
- `free_text`: `{ total, entries: [{ id, text }] }` newest first, limit 200, hidden entries excluded

---

## 10. Screens and routes

### 10.1 Public

- `/` Landing page: one paragraph, a "Join a session" code box, and a "Sign in to present" link.
- `/join` Code entry. `/j/{code}` deep link used by the QR code. If the session is in named mode, ask for a display name. Show a one-line privacy notice.
- `/j/{code}/live` Participant view.
- `/r/{sessionId}` Review pack (after the session ends).

### 10.2 Presenter (`/app/...`, auth required)

- `/app` Deck list: title, slide count, question count, last edited, "Present" and "Edit" buttons. Recent sessions list linking to reports.
- `/app/decks/{id}` **Editor.** Three areas:
  - Left: vertical thumbnail strip of all items, drag to reorder, with an "add" button between every pair of items offering "Question" or "Upload slides here".
  - Centre: preview of the selected item as participants will see it.
  - Right: properties panel. For questions: prompt, options, correct answer toggle, explanation, settings. For slides: extracted text (editable alt text) and speaker notes.
  - Upload progress and conversion status shown inline in the strip.
- `/app/sessions/{id}/console` **Presenter console.** Current item large, next item preview, speaker notes, participant count, response count, question controls (Close, Reveal, Reopen), results toggle, "I'm lost" count for the current slide, End session. Button to open the projector view in a new window.
- `/app/sessions/{id}/screen` **Projector view.** Full bleed, letterboxed slide or large-type question with live results. Join code and QR code in a corner badge (toggle with `J`). No controls visible.
- `/app/sessions/{id}/report` Per-item results, participation rate, per-participant table (named mode), confusion heatmap across slides, CSV export.

### 10.3 Keyboard and clicker support (console and projector)

Presentation clickers send Page Down and Page Up. Support:

- Next: Right Arrow, Space, Page Down
- Previous: Left Arrow, Page Up
- `C` close, `R` reveal, `H` toggle results on screen, `J` toggle join badge, `F` fullscreen

The projector window must handle these keys too, because it often has focus.

### 10.4 Participant view requirements

- Mobile first. Works at 320 px width. Tap targets at least 44 px.
- Slide: image scaled to width, pinch zoom allowed, extracted text as `alt`.
- Question: prompt, answer interface, clear "Answer sent" confirmation, ability to change the answer while open if `allow_change` is on.
- Closed: "Answers closed" with the participant's own answer shown.
- Revealed: correct answer highlighted, own answer marked, explanation, result bars.
- Persistent small "I'm lost" toggle on slide items.
- Scroll back: a control to browse earlier slides without leaving the live position, and a "Back to live" button.
- Lobby and ended states with clear messages.

---

## 11. Question types in this build

| Type         | Participant input      | Presenter and projector result                                               |
| ------------ | ---------------------- | ---------------------------------------------------------------------------- |
| `mcq`        | Pick one option        | Horizontal bars with counts and percentages, correct option marked on reveal |
| `multi`      | Pick one or more       | Same as `mcq`                                                                |
| `word_cloud` | Up to N short entries  | Word cloud sized by frequency, plus an accessible ranked list                |
| `free_text`  | One text answer        | Scrolling list of entries, each with a hide button on the console            |
| `rating`     | Tap a value on a scale | Distribution bars and the mean                                               |

Charts: build MCQ and rating bars with plain HTML and CSS. Use a small library only for word cloud layout. Every chart needs a text alternative (a table or list) for screen readers.

---

## 12. Slide conversion worker

### 12.1 Inputs and limits

- Accepted: `.pdf`, `.pptx`, `.ppt`, `.odp`. Reject everything else with a clear message. Keynote files are not supported: tell the user to export to PDF.
- Max file size 60 MB. Max 200 pages per upload. Max 300 items per deck.

### 12.2 Container

- Base: `node:22-slim` (or current LTS).
- Install: `libreoffice-impress`, `poppler-utils`, and fonts. Font coverage determines fidelity, so include `fonts-liberation`, `fonts-noto-core`, `fonts-noto-cjk`, `fonts-crosextra-carlito` (metric match for Calibri) and `fonts-crosextra-caladea` (metric match for Cambria).
- Run as a non-root user. No inbound ports except a health check.

### 12.3 Job loop

1. Every 2 seconds, call the Postgres function `claim_conversion_job()` which selects one `queued` job (or a `processing` job whose `locked_at` is older than 10 minutes and `attempts < 3`) using `FOR UPDATE SKIP LOCKED`, sets `status = 'processing'`, increments `attempts`, sets `locked_at`, and returns it.
2. Download the original from the `originals` bucket to a temp directory unique to the job.
3. Verify magic bytes match the declared type.
4. If not already a PDF, convert with LibreOffice headless:
   `soffice --headless --norestore -env:UserInstallation=file:///tmp/lo-{jobId} --convert-to pdf --outdir {tmp} {file}` with a 180 second timeout. Kill the process tree on timeout.
5. Count pages with `pdfinfo`. Fail the job if over the limit.
6. Rasterise with `pdftoppm -png -scale-to-x 1920 -scale-to-y -1`. Then use `sharp` to produce a WebP (quality 82) and a 320 px wide thumbnail WebP per page. Record width and height.
7. Extract text per page with `pdftotext -f N -l N -layout`. Trim and collapse whitespace. Store as `extracted_text`.
8. For `.pptx` only, extract speaker notes by reading the zip: follow `ppt/_rels/presentation.xml.rels` for slide order, then each slide's rels file for its `notesSlide`, and concatenate the `a:t` text nodes. **Hidden slides** (`show="0"` on the slide element) are omitted from LibreOffice's PDF output by default, so skip them when mapping notes to pages. If the visible slide count does not equal the PDF page count, skip notes entirely and log a warning. Never attach notes to the wrong slide.
9. Upload images to `slides/{workspaceId}/{deckId}/{jobId}/{n}.webp` and thumbnails alongside.
10. In one transaction: shift existing item positions at and after `insert_at_position` up by the page count, insert the new slide items, mark the job `done` with `page_count`.
11. On any error: mark `failed` with a user-safe message in `error`, and log the detail. Always delete the temp directory.

### 12.4 Editor integration

- The editor polls `GET /api/conversions/{id}` every 2 seconds while a job is `queued` or `processing`, shows a progress placeholder in the strip, then reloads items.
- Also support direct image upload (`.png`, `.jpg`, `.webp`) as a single slide item, processed in the web app with `sharp` without the worker. This is built in Phase 2 so the live session can be developed before the worker exists.

### 12.5 Known limitation to state in the UI

Animations and transitions are flattened: each slide becomes one image showing its final state. Show this once, at upload time. Per-step animation frames are a later phase (section 20).

---

## 13. Entitlements and metering (hooks only)

Monetisation comes later, but retrofitting gates is painful, so build the seams now.

- `packages/shared/entitlements.ts` exports `PLANS` (a map of plan name to limits and feature flags) and `can(workspace, feature)` and `limit(workspace, key)`.
- Define one plan, `free`, with generous values: `max_participants_per_session: 500`, `max_decks: 100`, `max_upload_mb: 60`, and every feature flag `true`.
- Every place that would later be gated must call `can` or `limit` now. Features to route through it: slide import, named reports, CSV export, review pack, confusion heatmap, student-paced mode.
- Write a `usage_events` row for: `session_started`, `participant_joined`, `slides_converted` (quantity is the page count), `export_generated`.
- No billing UI, no Stripe, no plan switching.

---

## 14. Repository structure

```
/
  apps/
    web/                    Next.js app
      app/                  routes (public, /app, /api)
      components/
      lib/
        supabase/           server, browser and admin client factories
        session/            state assembly, action dispatch, participant token
        realtime/           useSessionSync hook (section 8.2)
      tests/                Vitest unit tests
      e2e/                  Playwright tests
    worker/                 conversion service
      src/
      Dockerfile
      fixtures/             sample pdf and pptx files for tests
  packages/
    shared/                 Zod schemas, types, entitlements, constants
  supabase/
    migrations/
    seed.sql
    config.toml
  scripts/
    loadtest.ts             simulates participants (section 17.3)
  docs/
    DECISIONS.md
    RUNBOOK.md              how to run locally, deploy, and recover
  docker-compose.yml        worker for local development
  README.md
```

---

## 15. Environment variables

```
# apps/web
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=              # server only, never exposed to the browser
PARTICIPANT_TOKEN_SECRET=         # 32+ random bytes
NEXT_PUBLIC_APP_URL=              # used to build QR code links

# apps/worker
SUPABASE_URL=
SUPABASE_SECRET_KEY=
WORKER_POLL_INTERVAL_MS=2000
```

Provide `.env.example` files. Add a startup check in both apps that fails fast with a clear message if a variable is missing. Add a lint rule or test that fails if `SUPABASE_SECRET_KEY` is imported from any file under a client component path.

---

## 16. Build phases

Each phase lists tasks and acceptance criteria. All criteria must pass before stopping for review.

### Phase 0: Scaffold

Tasks:

- pnpm monorepo with `apps/web`, `apps/worker`, `packages/shared`.
- Next.js app with TypeScript strict, Tailwind, shadcn/ui, ESLint, Prettier.
- Supabase CLI local stack configured (`supabase start`).
- Vitest and Playwright configured with one passing example test each.
- GitHub Actions workflow: install, typecheck, lint, unit tests.
- `README.md` with local setup steps.

Acceptance:

- `pnpm dev` serves the landing page.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` all pass.

### Phase 1: Auth, tenancy, schema, RLS

Tasks:

- Migrations for every table in section 6, with RLS enabled and presenter policies.
- `is_workspace_member` helper. Trigger that creates a profile and a personal workspace on first sign in.
- Email magic link sign in, sign out, protected `/app` routes.
- Supabase client factories: browser, server (cookie based), admin (secret key, server only).
- Generated database types checked into `packages/shared`.

Acceptance:

- A new user can sign in and lands on an empty deck list.
- Automated RLS tests: user A cannot read or write user B's decks, items, sessions or responses. An unauthenticated client using only the publishable key can read zero rows from every table.

### Phase 2: Deck editor with questions and image slides

Tasks:

- Deck create, rename, archive.
- Editor layout (section 10.2) with thumbnail strip, preview, properties panel.
- Create, edit, delete and reorder items. Reorder in one transaction.
- All five question types authorable, with Zod validation shared between client and server.
- Direct image upload as a slide item (section 12.4).
- Autosave with a visible saved state. Optimistic UI with rollback on error.

Acceptance:

- A deck with 3 image slides and one of each question type can be built, reordered and reloaded with order preserved.
- Invalid questions (for example an MCQ with one option) cannot be saved, with a clear inline message.
- Unit tests cover the reorder logic and every content schema.

### Phase 3: Live session core (presenter-paced)

Tasks:

- Session creation: snapshot items, allocate a unique 6-digit join code (retry on collision, never start with 0), batch sign slide URLs.
- `session_apply_action` Postgres function with version check.
- Join flow, participant token cookie, resume on the same device.
- Participant state endpoint with strict answer key filtering.
- `useSessionSync` hook implementing section 8.2 in full, including polling fallback.
- Presenter console, projector view, participant view for slides and `mcq`.
- Response submission with full validation (section 7, item 6).
- Results endpoint and polling on console and projector.
- Keyboard and clicker shortcuts.
- QR code on lobby and join badge.

Acceptance:

- Playwright test with one presenter context and three participant contexts: all join, the presenter advances through slides and an MCQ, participants answer, the console shows correct counts, reveal shows the correct answer on participant devices.
- A participant joining mid-session sees the current item within 2 seconds.
- With Realtime blocked in the test (abort WebSocket requests), participants still follow the presenter within 5 seconds.
- Test: participant state for an open question never contains `answer_key` or `results`.
- Test: a response to a closed item, a non-current item, or with an unknown option id is rejected.
- Test: two identical presenter actions with the same `expected_version` advance the deck only once.

### Phase 4: Slide conversion worker

Tasks:

- Worker service, Dockerfile, docker-compose entry.
- `claim_conversion_job` function and the full pipeline in section 12.3.
- Signed upload from the editor, job creation, status polling, placeholder in the strip.
- Speaker notes shown on the console. Extracted text used as alt text and editable in the editor.
- Fixtures: a 10 page PDF, a PPTX with notes, a PPTX with one hidden slide, a corrupt file, a file with the wrong extension.

Acceptance:

- Each fixture produces the expected result: correct page counts, notes attached to the right slides, hidden slide handled, corrupt and mismatched files fail with a user-safe message.
- A 50 slide PPTX converts in under 90 seconds on a 1 vCPU, 1 GB container.
- A job whose worker is killed mid-run is picked up again and completes. A job that fails three times stays `failed`.
- Uploading slides into the middle of a deck preserves the order of existing items.

### Phase 5: Remaining question types and results views

Tasks:

- Participant and results views for `multi`, `word_cloud`, `free_text`, `rating`.
- Word cloud normalisation, optional profanity filter, per-participant entry limit.
- Moderation: hide entries from the console, reflected on the projector within 2 seconds.
- `allow_change` setting. Results toggle on the projector.
- Text alternatives for every chart.

Acceptance:

- End to end test covering every question type through open, close and reveal.
- Hidden entries never appear in participant or projector payloads.
- All results views pass an automated axe accessibility check.

### Phase 6: Student-paced mode and named identity

Tasks:

- Session creation options: mode and identity mode.
- Named mode: display name required at join, 1 to 40 characters, trimmed.
- Student-paced participant view: move freely through all items, answer in any order, progress indicator, submit confirmation at the end.
- `instant_feedback` setting: when on, the response endpoint returns correctness and explanation for that item only.
- Presenter progress grid: rows are participants, columns are questions, cells show answered, correct or incorrect. Polls every 2 seconds.
- Presenter can end the activity, which locks all answers.

Acceptance:

- End to end test: three participants complete a student-paced quiz at different speeds and the grid matches their answers.
- With `instant_feedback` off, no answer key data reaches a participant before the session ends.
- In anonymous mode no display name is requested or stored.

### Phase 7: After the session

Tasks:

- Report page: per-item results, participation rate, per-participant table in named mode.
- CSV export (one row per response, with item position, prompt, participant label, answer, correctness, timestamp).
- "I'm lost" flag on slides, live count on the console, heatmap in the report.
- Scroll back to earlier slides during a live session.
- Review pack at `/r/{sessionId}` for participants after the session ends: every slide and question, their own answers, correct answers and explanations. Signed URLs regenerated on demand.
- Session deletion removes participants, responses and flags.

Acceptance:

- Report numbers match the raw responses in a seeded test session.
- CSV opens cleanly in Excel with UTF-8 characters intact (include a byte order mark).
- A participant cannot open another participant's review pack.
- Deleting a session leaves no rows referencing it.

### Phase 8: Hardening and deployment

Tasks:

- Rate limiting as in section 7, item 10.
- Error and empty states on every screen. Offline banner on the participant view.
- Accessibility pass to WCAG 2.2 AA: keyboard operation, focus order, contrast, reduced motion, screen reader labels.
- Load test script and a written result (section 17.3).
- Security review against section 7, recorded in `docs/DECISIONS.md`.
- Privacy: a short privacy page, a data retention setting per workspace (default: delete participant data 12 months after a session ends) with a scheduled cleanup job.
- Deploy: Vercel project, Supabase project in London, worker on Fly.io or Railway. `docs/RUNBOOK.md` covering deploy, rollback, rotating secrets and reprocessing a failed conversion.

Acceptance:

- Load test passes the targets in section 18.1.
- Lighthouse accessibility score of 95 or above on the participant view and join page.
- A full session works end to end on the deployed environment using a real phone on mobile data.

---

## 17. Testing strategy

### 17.1 Unit (Vitest)

- Zod schemas for every content, settings and payload shape.
- State assembly for participants: answer key and results filtering for every item status.
- Response validation rules.
- Join code generation and collision retry.
- Participant token sign and verify, including expiry and wrong session.
- Reorder and insert-at-position logic.
- PPTX notes extraction, including the hidden slide case.

### 17.2 End to end (Playwright)

- Multi-context tests as listed in the phase acceptance criteria.
- Realtime-blocked variant of the core session test.
- Mobile viewport (375 by 667) for all participant flows.

### 17.3 Load test (`scripts/loadtest.ts`)

Simulate N participants against a local or staging stack: each joins, holds a version poll or socket, fetches state on change, and answers within a random 1 to 10 second window after a question opens. Parameters: participant count, number of questions. Output: join success rate, p50 and p95 latency for state and response endpoints, time from presenter action to 95 percent of clients holding the new version.

---

## 18. Non-functional requirements

### 18.1 Performance targets (300 participants in one session)

- 100 percent of joins succeed within 5 seconds each when 300 people join over 60 seconds.
- After a presenter action, 95 percent of connected clients show the new item within 2 seconds on sockets, or within 5 seconds on polling.
- Response submission p95 under 500 ms.
- Slide images under 300 KB at 1920 px width for typical text slides.

If the state endpoint becomes the bottleneck, split it into a CDN-cacheable public part keyed by version and a small per-participant part. Do not do this pre-emptively.

### 18.2 Browser support

Latest two versions of Safari (iOS and macOS), Chrome (Android and desktop), Edge and Firefox.

### 18.3 Privacy and data protection

- Collect the minimum: anonymous mode stores no name and no IP address in application tables.
- UK and EU hosting for database and storage.
- Presenter can delete any session and its data. Workspace owner can delete the workspace.
- No third-party analytics or trackers on participant pages.

---

## 19. Known pitfalls

1. **Shared IP addresses.** See section 7, item 10. Also relevant if you are tempted to use Supabase anonymous sign-ins for participants: their rate limits are per IP and will break in a lecture theatre. Use the custom participant token as specified.
2. **Thundering herd.** 300 clients refetching at once after each action. Keep the jitter in section 8.2 and keep the state endpoint to one or two queries.
3. **Realtime connection caps.** Confirm the plan's concurrent connection limit before a large session. Polling fallback must be silent and automatic.
4. **Signed URL expiry.** Long sessions and review packs outlive a URL. Regenerate when near expiry and never store signed URLs in the deck tables.
5. **Position gaps and duplicates.** Reorder, delete and insert must each run in one transaction, with the deferred unique constraint as the safety net.
6. **Font substitution.** Missing fonts change slide layout. The font list in section 12.2 is the minimum.
7. **LibreOffice concurrency.** Two conversions sharing a profile directory will corrupt each other. Always pass a unique `UserInstallation` path, and process one job at a time per worker instance.
8. **Mobile browser sleep.** Phones suspend background tabs and drop sockets. Refetch on `visibilitychange` and `online` events.
9. **Clicker double presses.** Handled by `expected_version`. Do not remove it.
10. **Editing a deck during a live session.** Safe because sessions use a snapshot. Show a notice in the editor that changes apply to future sessions only.
11. **Next.js caching.** Every state, results and version handler must opt out of framework caching explicitly, apart from the deliberate 1 second CDN cache on the version endpoint.
12. **Clock assumptions.** Never compare client timestamps with server timestamps. Use `state_version` for ordering.

---

## 20. Later phases (not part of this build)

Listed so that current design choices leave room for them.

- **Animation build frames.** For PPTX files, read each slide's animation timeline, and for simple on-click entrance effects generate one slide variant per step by hiding the shapes not yet revealed, then convert each variant. Model as extra `items` rows sharing a `build_group` so the editor shows them as one slide.
- **AI question generation.** Use `extracted_text` and `speaker_notes` to draft questions placed after the relevant slide, for the presenter to accept or edit. Put the model call behind a provider-agnostic interface and write a `usage_events` row per call.
- **Billing.** Stripe subscriptions mapped to `workspaces.plan`. Paid plans and their gates are driven entirely from `PLANS` in `packages/shared/entitlements.ts`.
- **Team workspaces.** Invitations, shared question banks, roles beyond owner and editor.
- **More question types.** Ranking, numeric answer, image hotspot, audience Q and A with upvotes.
- **Institutional features.** Single sign-on, LTI integration with Canvas and Moodle, grade passback, a data processing agreement.
- **Result push over Realtime** to replace presenter polling if needed at larger scale.

---

## 21. Decisions for the owner before or during Phase 0

The agent should ask these at the first review and record the answers in `docs/DECISIONS.md`. Defaults are given so work is never blocked.

1. Product name and domain. Default: keep the working name "Lectern" behind a single `APP_NAME` constant.
2. Supabase plan for launch. Default: Free for development, Pro before any session above 150 participants.
3. Worker host. Default: Fly.io, London region.
4. Presenter sign in methods. Default: email magic link only.
5. Default data retention. Default: 12 months after a session ends.
6. Whether anonymous sessions should allow an optional nickname. Default: no.
