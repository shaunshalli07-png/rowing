-- Live sessions, participants, responses and metering (build plan section 6).

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Kept when a deck is hard deleted, so past results survive.
  deck_id uuid references public.decks (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  title text,
  join_code text not null check (join_code ~ '^[1-9][0-9]{5}$'),
  mode text not null default 'presenter_paced'
    check (mode in ('presenter_paced', 'student_paced')),
  identity_mode text not null default 'anonymous'
    check (identity_mode in ('anonymous', 'named')),
  status text not null default 'lobby' check (status in ('lobby', 'live', 'ended')),
  current_position int not null default 0 check (current_position >= 0),
  max_position_reached int not null default 0 check (max_position_reached >= 0),
  results_on_screen boolean not null default true,
  state_version int not null default 0,
  settings jsonb not null default '{}',
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.sessions enable row level security;
-- A join code must be unique among sessions that have not ended.
create unique index sessions_active_code on public.sessions (join_code) where status <> 'ended';
create index sessions_workspace on public.sessions (workspace_id, created_at desc);
create index sessions_deck on public.sessions (deck_id);

create table public.session_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  position int not null check (position >= 0),
  source_item_id uuid,
  -- Copied from items when the session is created.
  type text not null
    check (type in ('slide', 'mcq', 'multi', 'word_cloud', 'free_text', 'rating')),
  content jsonb not null default '{}',
  answer_key jsonb,
  settings jsonb not null default '{}',
  image_path text,
  thumb_path text,
  width int,
  height int,
  extracted_text text,
  speaker_notes text,
  -- Cached signed URL for the slide image.
  image_url text,
  image_url_expires_at timestamptz,
  status text not null check (status in ('showing', 'pending', 'open', 'closed', 'revealed')),
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, position),
  check ((type = 'slide') = (status = 'showing'))
);
alter table public.session_items enable row level security;

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 40),
  -- For the review pack link.
  review_token_hash text,
  -- Student-paced only.
  paced_position int not null default 0 check (paced_position >= 0),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.participants enable row level security;
create index participants_session on public.participants (session_id);

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  session_item_id uuid not null references public.session_items (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  payload jsonb not null,
  -- Null when the item has no answer key.
  is_correct boolean,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (session_item_id, participant_id)
);
alter table public.responses enable row level security;
create index responses_session_item on public.responses (session_item_id);
create index responses_session on public.responses (session_id);
create index responses_participant on public.responses (participant_id);
create trigger responses_set_updated_at
  before update on public.responses
  for each row execute function public.set_updated_at();

create table public.confusion_flags (
  session_item_id uuid not null references public.session_items (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_item_id, participant_id)
);
alter table public.confusion_flags enable row level security;
create index confusion_flags_participant on public.confusion_flags (participant_id);

-- Metering hook: written now, billed later.
create table public.usage_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null,
  quantity int not null default 1,
  meta jsonb,
  created_at timestamptz not null default now()
);
alter table public.usage_events enable row level security;
create index usage_events_workspace on public.usage_events (workspace_id, created_at desc);

create function public.can_access_session(session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sessions s
    where s.id = can_access_session.session_id
      and public.is_workspace_member(s.workspace_id)
  );
$$;

create function public.can_access_session_item(session_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.session_items si
    join public.sessions s on s.id = si.session_id
    where si.id = can_access_session_item.session_item_id
      and public.is_workspace_member(s.workspace_id)
  );
$$;

revoke all on function public.can_access_session(uuid) from public, anon;
revoke all on function public.can_access_session_item(uuid) from public, anon;
grant execute on function public.can_access_session(uuid) to authenticated, service_role;
grant execute on function public.can_access_session_item(uuid) to authenticated, service_role;

-- Sessions and their item snapshots: workspace members have full access.
create policy sessions_select on public.sessions
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy sessions_insert on public.sessions
  for insert to authenticated with check (public.is_workspace_member(workspace_id));
create policy sessions_update on public.sessions
  for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));
create policy sessions_delete on public.sessions
  for delete to authenticated using (public.is_workspace_member(workspace_id));

create policy session_items_select on public.session_items
  for select to authenticated using (public.can_access_session(session_id));
create policy session_items_insert on public.session_items
  for insert to authenticated with check (public.can_access_session(session_id));
create policy session_items_update on public.session_items
  for update to authenticated
  using (public.can_access_session(session_id))
  with check (public.can_access_session(session_id));
create policy session_items_delete on public.session_items
  for delete to authenticated using (public.can_access_session(session_id));

-- Participant data: presenters read and delete it. It is only ever written by
-- the server with the secret key, after validation (security rules 7.1, 7.6).
revoke insert, update on public.participants from authenticated;
revoke insert, update on public.responses from authenticated;
revoke insert, update on public.confusion_flags from authenticated;

create policy participants_select on public.participants
  for select to authenticated using (public.can_access_session(session_id));
create policy participants_delete on public.participants
  for delete to authenticated using (public.can_access_session(session_id));

create policy responses_select on public.responses
  for select to authenticated using (public.can_access_session(session_id));
create policy responses_delete on public.responses
  for delete to authenticated using (public.can_access_session(session_id));

create policy confusion_flags_select on public.confusion_flags
  for select to authenticated using (public.can_access_session_item(session_item_id));
create policy confusion_flags_delete on public.confusion_flags
  for delete to authenticated using (public.can_access_session_item(session_item_id));

-- Usage events: read only for members, written by the server.
revoke insert, update, delete on public.usage_events from authenticated;

create policy usage_events_select on public.usage_events
  for select to authenticated using (public.is_workspace_member(workspace_id));
