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
