-- Phase 8: rate limiting, data retention and cleanup
-- (build plan section 7 item 10, section 16 Phase 8 and section 18.3).

-- Rate limiting. Fixed windows counted in Postgres, so every instance of the
-- web app shares the same counts. Keys are built by the server and never hold
-- a raw IP address: an IP is hashed with a secret before it gets here.
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
-- No policies: only the server, with the secret key, reads or writes this.
revoke all on public.rate_limits from anon, authenticated;
create index rate_limits_window on public.rate_limits (window_start);

create function public.rate_limit_window(p_window_seconds int)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
$$;

-- Counts one event and returns how many the key has had in this window.
create function public.rate_limit_hit(p_key text, p_window_seconds int)
returns int
language sql
security invoker
set search_path = ''
as $$
  insert into public.rate_limits (key, window_start, count)
  values (p_key, public.rate_limit_window(p_window_seconds), 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count;
$$;

-- How many events the key has had in this window, without counting one.
create function public.rate_limit_count(p_key text, p_window_seconds int)
returns int
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select r.count from public.rate_limits r
    where r.key = p_key and r.window_start = public.rate_limit_window(p_window_seconds)
  ), 0);
$$;

revoke all on function public.rate_limit_window(int) from public, anon, authenticated;
revoke all on function public.rate_limit_hit(text, int) from public, anon, authenticated;
revoke all on function public.rate_limit_count(text, int) from public, anon, authenticated;
grant execute on function public.rate_limit_window(int) to service_role;
grant execute on function public.rate_limit_hit(text, int) to service_role;
grant execute on function public.rate_limit_count(text, int) to service_role;

-- Data retention: how long after a session ends its participant data is kept.
alter table public.workspaces
  add column retention_months int not null default 12
  check (retention_months between 1 and 60);
grant update (retention_months) on public.workspaces to authenticated;

-- Set when the cleanup job has removed a session's participants, responses
-- and flags. The session and its slides remain, so the presenter can see why
-- the report is empty.
alter table public.sessions add column participant_data_deleted_at timestamptz;

-- When the worker removed an uploaded original from storage.
alter table public.conversion_jobs add column original_removed_at timestamptz;

-- The scheduled cleanup. The worker runs it once a day with the secret key.
--   1. Ends sessions that were left running, which also frees their codes.
--   2. Deletes participant data once a workspace's retention period is over.
--   3. Drops old rate limit counters.
create function public.cleanup_expired_data()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ended int;
  v_sessions int;
  v_participants int;
  v_counters int;
begin
  with closed as (
    update public.sessions s
      set status = 'ended', ended_at = now(), state_version = state_version + 1
      where (s.status = 'live' and s.started_at < now() - interval '24 hours')
         or (s.status = 'lobby' and s.created_at < now() - interval '7 days')
      returning s.id
  ), items as (
    update public.session_items si
      set status = 'closed', closed_at = now()
      from closed
      where si.session_id = closed.id and si.status = 'open'
      returning si.id
  )
  select (select count(*) from closed) into v_ended;

  with due as (
    select s.id
    from public.sessions s
    join public.workspaces w on w.id = s.workspace_id
    where s.status = 'ended'
      and s.participant_data_deleted_at is null
      and s.ended_at < now() - make_interval(months => w.retention_months)
  ), gone as (
    -- Responses and flags go with their participant (foreign key cascade).
    delete from public.participants p using due where p.session_id = due.id
    returning p.id
  ), marked as (
    update public.sessions s set participant_data_deleted_at = now()
      from due where s.id = due.id
      returning s.id
  )
  select (select count(*) from marked), (select count(*) from gone)
    into v_sessions, v_participants;

  delete from public.rate_limits r where r.window_start < now() - interval '1 day';
  get diagnostics v_counters = row_count;

  return jsonb_build_object(
    'sessions_ended', v_ended,
    'sessions_cleared', v_sessions,
    'participants_deleted', v_participants,
    'rate_limit_rows_deleted', v_counters
  );
end;
$$;

-- Slide files that no deck item and no session item points to any more, and
-- that are at least a day old (so a conversion in progress is never touched).
-- Definer, because it reads the storage schema. The worker deletes the files
-- through the storage API.
create function public.orphaned_slide_files(p_limit int default 500)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'slides'
    and o.created_at < now() - interval '1 day'
    and not exists (
      select 1 from public.items i where i.image_path = o.name or i.thumb_path = o.name
    )
    and not exists (
      select 1 from public.session_items si
      where si.image_path = o.name or si.thumb_path = o.name
    )
  order by o.created_at
  limit greatest(1, least(p_limit, 1000));
$$;

revoke all on function public.cleanup_expired_data() from public, anon, authenticated;
revoke all on function public.orphaned_slide_files(int) from public, anon, authenticated;
grant execute on function public.cleanup_expired_data() to service_role;
grant execute on function public.orphaned_slide_files(int) to service_role;

create index items_image_path on public.items (image_path) where image_path is not null;
create index items_thumb_path on public.items (thumb_path) where thumb_path is not null;
create index session_items_image_path on public.session_items (image_path)
  where image_path is not null;
create index session_items_thumb_path on public.session_items (thumb_path)
  where thumb_path is not null;

-- Every stored file of one workspace, for deleting the workspace (build plan
-- section 18.3). Paths in both buckets start with the workspace id. Definer,
-- because it reads the storage schema. Server only.
create function public.workspace_storage_files(p_workspace_id uuid)
returns table (bucket text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id in ('slides', 'originals')
    and o.name like p_workspace_id::text || '/%';
$$;

revoke all on function public.workspace_storage_files(uuid) from public, anon, authenticated;
grant execute on function public.workspace_storage_files(uuid) to service_role;
