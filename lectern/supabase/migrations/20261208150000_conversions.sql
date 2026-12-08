-- Phase 4: the slide conversion queue (build plan section 12.3). These
-- functions are for the worker only, which connects with the secret key.

-- A job the worker has stopped reporting on for this long is taken to be
-- abandoned (the worker crashed or was replaced) and may be claimed again.
create function public.conversion_stale_after()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '10 minutes' $$;
revoke all on function public.conversion_stale_after() from public, anon, authenticated;
grant execute on function public.conversion_stale_after() to service_role;

-- Claims one job: the oldest queued job, or a processing job whose lock has
-- gone stale and which has attempts left. SKIP LOCKED lets several workers
-- poll without waiting on each other or claiming the same job.
create function public.claim_conversion_job(p_stale_after interval default null)
returns setof public.conversion_jobs
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_stale timestamptz := now() - coalesce(p_stale_after, public.conversion_stale_after());
begin
  -- Abandoned three times: give up, with a message the presenter can act on.
  update public.conversion_jobs
  set status = 'failed',
      error = 'We could not convert this file. Try exporting it to PDF and uploading that.',
      locked_at = null,
      finished_at = now()
  where status = 'processing' and locked_at < v_stale and attempts >= 3;

  return query
  with next as (
    select j.id
    from public.conversion_jobs j
    where j.status = 'queued'
      or (j.status = 'processing' and j.locked_at < v_stale and j.attempts < 3)
    order by j.created_at
    for update skip locked
    limit 1
  )
  update public.conversion_jobs j
  set status = 'processing', attempts = j.attempts + 1, locked_at = now(), error = null
  from next
  where j.id = next.id
  returning j.*;
end;
$$;
revoke all on function public.claim_conversion_job(interval) from public, anon, authenticated;
grant execute on function public.claim_conversion_job(interval) to service_role;

-- Tells the queue the worker is still on the job, so a long conversion is
-- not mistaken for an abandoned one. False means the job is no longer this
-- worker's to finish.
create function public.touch_conversion_job(p_job_id uuid, p_attempt int)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.conversion_jobs
  set locked_at = now()
  where id = p_job_id and status = 'processing' and attempts = p_attempt;
  return found;
end;
$$;
revoke all on function public.touch_conversion_job(uuid, int) from public, anon, authenticated;
grant execute on function public.touch_conversion_job(uuid, int) to service_role;

-- Finishes a job in one transaction: makes room in the deck at the insert
-- position, adds one slide item per page and marks the job done. p_pages is
-- an array, in page order, of
-- { image_path, thumb_path, width, height, extracted_text, speaker_notes }.
-- Calling it again for a finished job changes nothing.
create function public.complete_conversion_job(p_job_id uuid, p_attempt int, p_pages jsonb)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.conversion_jobs;
  v_count int;
  v_pages int := jsonb_array_length(p_pages);
  v_position int;
begin
  select * into v_job from public.conversion_jobs where id = p_job_id for update;
  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;
  if v_job.status = 'done' then
    return v_job.page_count;
  end if;
  if v_job.status <> 'processing' or v_job.attempts <> p_attempt then
    raise exception 'job_not_claimed' using errcode = 'P0001';
  end if;
  if v_pages < 1 then
    raise exception 'no_pages' using errcode = 'P0001';
  end if;

  -- Same lock as the editor's own changes, so they run one at a time.
  perform 1 from public.decks d where d.id = v_job.deck_id for update;
  select count(*) into v_count from public.items i where i.deck_id = v_job.deck_id;
  if v_count + v_pages > 300 then
    raise exception 'deck_full' using errcode = 'P0001';
  end if;

  -- The deck may have changed since the upload: clamp to its current length.
  v_position := least(coalesce(v_job.insert_at_position, v_count), v_count);

  update public.items
  set position = position + v_pages
  where deck_id = v_job.deck_id and position >= v_position;

  insert into public.items
    (deck_id, position, type, content, settings, image_path, thumb_path,
     width, height, extracted_text, speaker_notes, source_job_id)
  select
    v_job.deck_id,
    v_position + (page.n - 1)::int,
    'slide',
    '{}'::jsonb,
    '{}'::jsonb,
    page.value ->> 'image_path',
    page.value ->> 'thumb_path',
    (page.value ->> 'width')::int,
    (page.value ->> 'height')::int,
    nullif(page.value ->> 'extracted_text', ''),
    nullif(page.value ->> 'speaker_notes', ''),
    v_job.id
  from jsonb_array_elements(p_pages) with ordinality as page(value, n);

  update public.decks set updated_at = now() where id = v_job.deck_id;
  update public.conversion_jobs
  set status = 'done', page_count = v_pages, error = null, locked_at = null, finished_at = now()
  where id = v_job.id;
  return v_pages;
end;
$$;
revoke all on function public.complete_conversion_job(uuid, int, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_conversion_job(uuid, int, jsonb) to service_role;

-- Records a failure. A fault that might not happen again (p_retry) puts the
-- job back in the queue until its three attempts are used. p_error is shown
-- to the presenter, so it must be safe and plain.
create function public.fail_conversion_job(
  p_job_id uuid,
  p_attempt int,
  p_error text,
  p_retry boolean default false
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.conversion_jobs;
  v_status text;
begin
  select * into v_job from public.conversion_jobs where id = p_job_id for update;
  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;
  if v_job.status <> 'processing' or v_job.attempts <> p_attempt then
    return v_job.status;
  end if;

  v_status := case when p_retry and v_job.attempts < 3 then 'queued' else 'failed' end;
  update public.conversion_jobs
  set status = v_status,
      error = case when v_status = 'failed' then left(p_error, 500) end,
      locked_at = null,
      finished_at = case when v_status = 'failed' then now() end
  where id = v_job.id;
  return v_status;
end;
$$;
revoke all on function public.fail_conversion_job(uuid, int, text, boolean)
  from public, anon, authenticated;
grant execute on function public.fail_conversion_job(uuid, int, text, boolean) to service_role;
