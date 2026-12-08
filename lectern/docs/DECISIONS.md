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

## Open questions for the owner (plan section 21)

Defaults are in use until answered.

| #   | Question                                | Default in use                                                      | Answer |
| --- | --------------------------------------- | ------------------------------------------------------------------- | ------ |
| 1   | Product name and domain                 | "Lectern", behind `APP_NAME` in `packages/shared`                   |        |
| 2   | Supabase plan for launch                | Free for development, Pro before any session above 150 participants |        |
| 3   | Worker host                             | Fly.io, London                                                      |        |
| 4   | Presenter sign in methods               | Email magic link only                                               |        |
| 5   | Default data retention                  | 12 months after a session ends                                      |        |
| 6   | Optional nickname in anonymous sessions | No                                                                  |        |
