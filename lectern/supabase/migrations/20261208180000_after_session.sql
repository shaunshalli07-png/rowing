-- Phase 7: after the session (build plan sections 9, 10 and 16).

-- The report: every item with its results, who answered, and how many people
-- flagged each slide. Security invoker, so row level security limits it to
-- members of the session's workspace. Hidden entries are included and marked,
-- as on the console. Names appear only for a named session.
create function public.session_report(p_session_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'mode', s.mode,
      'identity_mode', s.identity_mode, 'created_at', s.created_at,
      'started_at', s.started_at, 'ended_at', s.ended_at
    ),
    'participant_count',
      (select count(*) from public.participants p where p.session_id = s.id),
    -- People who answered at least one question.
    'active_count',
      (select count(distinct r.participant_id) from public.responses r where r.session_id = s.id),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', si.id, 'position', si.position, 'type', si.type,
          'content', si.content, 'answer_key', si.answer_key,
          'label', nullif(btrim(coalesce(si.extracted_text, '')), ''),
          'response_count',
            (select count(*) from public.responses r where r.session_item_id = si.id),
          'correct_count',
            (select count(*) from public.responses r
              where r.session_item_id = si.id and r.is_correct),
          'lost_count',
            (select count(*) from public.confusion_flags f where f.session_item_id = si.id),
          'results', case when si.type <> 'slide' then public.item_results(si.id, true) end
        )
        order by si.position
      )
      from public.session_items si
      where si.session_id = s.id
    ), '[]'::jsonb),
    'participants', case when s.identity_mode = 'named' then coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id, 'name', p.display_name,
          'answered', (select count(*) from public.responses r where r.participant_id = p.id),
          'marked',
            (select count(*) from public.responses r
              where r.participant_id = p.id and r.is_correct is not null),
          'correct',
            (select count(*) from public.responses r where r.participant_id = p.id and r.is_correct)
        )
        order by p.joined_at, p.id
      )
      from public.participants p
      where p.session_id = s.id
    ), '[]'::jsonb) end
  )
  from public.sessions s
  where s.id = p_session_id;
$$;

-- One row for each response, for the CSV export. The participant label is
-- the name in a named session and "Participant N" (joining order) otherwise.
create function public.session_export(p_session_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'title', s.title,
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'position', si.position, 'type', si.type, 'content', si.content,
          'participant', coalesce(
            case when s.identity_mode = 'named' then p.display_name end,
            'Participant ' || p.number
          ),
          'payload', r.payload, 'is_correct', r.is_correct, 'answered_at', r.updated_at
        )
        order by si.position, p.number
      )
      from public.responses r
      join public.session_items si on si.id = r.session_item_id
      join (
        select x.id, x.display_name,
               row_number() over (order by x.joined_at, x.id) as number
        from public.participants x
        where x.session_id = s.id
      ) p on p.id = r.participant_id
      where r.session_id = s.id
    ), '[]'::jsonb)
  )
  from public.sessions s
  where s.id = p_session_id;
$$;

revoke all on function public.session_report(uuid) from public, anon;
revoke all on function public.session_export(uuid) from public, anon;
grant execute on function public.session_report(uuid) to authenticated, service_role;
grant execute on function public.session_export(uuid) to authenticated, service_role;

-- Toggles a participant's "I'm lost" flag on the slide being shown. Server
-- only. The version does not move: the console picks the count up by polling,
-- and nobody else needs to refetch because one person tapped a button.
create function public.toggle_lost(p_session_id uuid, p_participant_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.sessions;
  v_item uuid;
begin
  select * into s from public.sessions x where x.id = p_session_id;
  if not found then
    return jsonb_build_object('error', 'session_not_found');
  end if;
  if s.status <> 'live' or s.mode <> 'presenter_paced' then
    return jsonb_build_object('error', 'session_not_live');
  end if;
  if not exists (
    select 1 from public.participants p
    where p.id = p_participant_id and p.session_id = p_session_id
  ) then
    return jsonb_build_object('error', 'not_a_participant');
  end if;

  select si.id into v_item from public.session_items si
    where si.session_id = s.id and si.position = s.current_position and si.type = 'slide';
  if v_item is null then
    return jsonb_build_object('error', 'not_a_slide');
  end if;

  delete from public.confusion_flags f
    where f.session_item_id = v_item and f.participant_id = p_participant_id;
  if found then
    return jsonb_build_object('flagged', false);
  end if;
  insert into public.confusion_flags (session_item_id, participant_id)
    values (v_item, p_participant_id)
    on conflict do nothing;
  return jsonb_build_object('flagged', true);
end;
$$;

revoke all on function public.toggle_lost(uuid, uuid) from public, anon, authenticated;
grant execute on function public.toggle_lost(uuid, uuid) to service_role;

-- Deletes a session and everything recorded in it. The foreign keys cascade
-- to its items, participants, responses and flags. Usage events are kept for
-- metering but lose their pointer to the session, so no row refers to it
-- afterwards. Definer, because presenters cannot edit usage events: access is
-- checked here first.
create function public.delete_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_access_session(p_session_id) then
    return false;
  end if;
  update public.usage_events
    set meta = meta - 'session_id'
    where meta ->> 'session_id' = p_session_id::text;
  delete from public.sessions where id = p_session_id;
  return true;
end;
$$;

revoke all on function public.delete_session(uuid) from public, anon;
grant execute on function public.delete_session(uuid) to authenticated, service_role;

-- Looking up a review pack link by its token hash.
create index participants_review_token on public.participants (review_token_hash)
  where review_token_hash is not null;
