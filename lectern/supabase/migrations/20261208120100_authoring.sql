-- Authoring: decks, items and conversion jobs (build plan section 6).

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.set_updated_at() from public, anon, authenticated;

create table public.decks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null default 'Untitled deck' check (char_length(title) between 1 and 200),
  created_by uuid references auth.users (id) on delete set null,
  settings jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.decks enable row level security;
create index decks_workspace on public.decks (workspace_id, updated_at desc);
create trigger decks_set_updated_at
  before update on public.decks
  for each row execute function public.set_updated_at();

create table public.conversion_jobs (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  original_path text not null,
  original_name text,
  mime text,
  size_bytes bigint check (size_bytes >= 0),
  insert_at_position int check (insert_at_position >= 0),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'done', 'failed')),
  attempts int not null default 0,
  locked_at timestamptz,
  error text,
  page_count int,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.conversion_jobs enable row level security;
create index conversion_jobs_status on public.conversion_jobs (status, created_at);
create index conversion_jobs_deck on public.conversion_jobs (deck_id);
create index conversion_jobs_workspace on public.conversion_jobs (workspace_id);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references public.decks (id) on delete cascade,
  -- Dense 0..n-1, rewritten on reorder.
  position int not null check (position >= 0),
  type text not null
    check (type in ('slide', 'mcq', 'multi', 'word_cloud', 'free_text', 'rating')),
  -- Public: prompt, options, labels.
  content jsonb not null default '{}',
  -- Private: correct ids, explanation. Never sent to participants before reveal.
  answer_key jsonb,
  settings jsonb not null default '{}',
  -- Slides only. Paths in the private slides bucket, never signed URLs.
  image_path text,
  thumb_path text,
  width int,
  height int,
  extracted_text text,
  speaker_notes text,
  source_job_id uuid references public.conversion_jobs (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint items_deck_position_key unique (deck_id, position) deferrable initially deferred
);
alter table public.items enable row level security;
-- The unique constraint above provides the (deck_id, position) index.

create function public.can_access_deck(deck_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.decks d
    where d.id = can_access_deck.deck_id
      and public.is_workspace_member(d.workspace_id)
  );
$$;
revoke all on function public.can_access_deck(uuid) from public, anon;
grant execute on function public.can_access_deck(uuid) to authenticated, service_role;

create policy decks_select on public.decks
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy decks_insert on public.decks
  for insert to authenticated with check (public.is_workspace_member(workspace_id));
create policy decks_update on public.decks
  for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));
create policy decks_delete on public.decks
  for delete to authenticated using (public.is_workspace_member(workspace_id));

create policy items_select on public.items
  for select to authenticated using (public.can_access_deck(deck_id));
create policy items_insert on public.items
  for insert to authenticated with check (public.can_access_deck(deck_id));
create policy items_update on public.items
  for update to authenticated
  using (public.can_access_deck(deck_id))
  with check (public.can_access_deck(deck_id));
create policy items_delete on public.items
  for delete to authenticated using (public.can_access_deck(deck_id));

-- Conversion jobs: presenters create and read them. Only the worker (secret
-- key) changes their status. The deck must belong to the stated workspace.
revoke update, delete on public.conversion_jobs from authenticated;

create policy conversion_jobs_select on public.conversion_jobs
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy conversion_jobs_insert on public.conversion_jobs
  for insert to authenticated
  with check (
    public.is_workspace_member(workspace_id)
    and exists (
      select 1 from public.decks d
      where d.id = deck_id and d.workspace_id = conversion_jobs.workspace_id
    )
  );
