-- Phase 6: student-paced mode and named identity (build plan sections 5, 7 and 9).

-- When a participant in a student-paced session said they had finished.
-- Their answers are locked from then on.
alter table public.participants add column finished_at timestamptz;

-- create_session gains the options chosen when a session is created.
drop function public.create_session(uuid, text);

create function public.create_session(
  p_deck_id uuid,
  p_join_code text,
  p_mode text default 'presenter_paced',
  p_identity_mode text default null,
  p_instant_feedback boolean default false
)
returns public.sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deck public.decks;
  v_session public.sessions;
  v_items int;
begin
  select * into v_deck from public.decks d where d.id = p_deck_id and d.archived_at is null;
  if not found then
    raise exception 'deck_not_found' using errcode = 'P0002';
  end if;

  select count(*) into v_items from public.items i where i.deck_id = p_deck_id;
  if v_items = 0 then
    raise exception 'deck_empty' using errcode = 'P0001';
  end if;

  insert into public.sessions
    (workspace_id, deck_id, created_by, title, join_code, mode, identity_mode, settings)
  values (
    v_deck.workspace_id,
    v_deck.id,
    (select auth.uid()),
    v_deck.title,
    p_join_code,
    coalesce(p_mode, 'presenter_paced'),
    coalesce(
      p_identity_mode,
      nullif(v_deck.settings ->> 'default_identity_mode', ''),
      'anonymous'
    ),
    jsonb_build_object(
      'auto_open', coalesce((v_deck.settings ->> 'auto_open')::boolean, true),
      'allow_scroll_back', true,
      -- Only meaningful when each participant sets their own pace.
      'instant_feedback',
        coalesce(p_mode, 'presenter_paced') = 'student_paced' and coalesce(p_instant_feedback, false)
    )
  )
  returning * into v_session;

  insert into public.session_items
    (session_id, position, source_item_id, type, content, answer_key, settings,
     image_path, thumb_path, width, height, extracted_text, speaker_notes, status)
  select
    v_session.id, i.position, i.id, i.type, i.content, i.answer_key, i.settings,
    i.image_path, i.thumb_path, i.width, i.height, i.extracted_text, i.speaker_notes,
    case when i.type = 'slide' then 'showing' else 'pending' end
  from public.items i
  where i.deck_id = p_deck_id
  order by i.position;

  return v_session;
end;
$$;

revoke all on function public.create_session(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.create_session(uuid, text, text, text, boolean)
  to authenticated, service_role;

-- Presenter actions, now aware of the mode. In a student-paced session the
-- presenter only starts and ends: starting opens every question at once and
-- ending closes them all, which locks every answer.
create or replace function public.session_apply_action(
  p_session_id uuid,
  p_action text,
  p_expected_version int,
  p_position int default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.sessions;
  it public.session_items;
  v_total int;
  v_target int;
  v_auto_open boolean;
  v_changed boolean := false;
begin
  select * into s from public.sessions x where x.id = p_session_id for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;

  if s.state_version <> p_expected_version then
    return jsonb_build_object('stale', true, 'v', s.state_version);
  end if;

  if s.status = 'ended' then
    raise exception 'session_ended' using errcode = 'P0001';
  end if;

  if s.mode = 'student_paced' and p_action not in ('start', 'end') then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;

  select count(*) into v_total from public.session_items si where si.session_id = s.id;
  v_auto_open := coalesce((s.settings ->> 'auto_open')::boolean, true);

  if p_action = 'start' then
    if s.status <> 'lobby' then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    update public.sessions
      set status = 'live', started_at = now(), current_position = 0, max_position_reached = 0
      where id = s.id;
    if s.mode = 'student_paced' then
      update public.session_items
        set status = 'open', opened_at = now()
        where session_id = s.id and type <> 'slide' and status = 'pending';
    else
      v_target := 0;
    end if;
    v_changed := true;

  elsif p_action in ('next', 'prev', 'goto') then
    if s.status <> 'live' then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    v_target := case p_action
      when 'next' then s.current_position + 1
      when 'prev' then s.current_position - 1
      else p_position
    end;
    if v_target is null then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    v_target := greatest(0, least(v_total - 1, v_target));
    if v_target <> s.current_position then
      update public.sessions
        set current_position = v_target,
            max_position_reached = greatest(max_position_reached, v_target)
        where id = s.id;
      v_changed := true;
    else
      v_target := null; -- Already there: nothing to enter.
    end if;

  elsif p_action in ('open', 'close', 'reveal') then
    if s.status <> 'live' then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    select * into it from public.session_items si
      where si.session_id = s.id and si.position = s.current_position
      for update;
    if not found or it.type = 'slide' then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;

    if p_action = 'open' and it.status in ('pending', 'closed') then
      update public.session_items
        set status = 'open', opened_at = coalesce(opened_at, now()), closed_at = null
        where id = it.id;
    elsif p_action = 'close' and it.status = 'open' then
      update public.session_items set status = 'closed', closed_at = now() where id = it.id;
    elsif p_action = 'reveal' and it.status in ('open', 'closed') then
      update public.session_items
        set status = 'revealed', closed_at = coalesce(closed_at, now())
        where id = it.id;
    else
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    v_changed := true;

  elsif p_action = 'toggle_results_on_screen' then
    update public.sessions set results_on_screen = not results_on_screen where id = s.id;
    v_changed := true;

  elsif p_action = 'end' then
    -- Lock the item rows first, so no answer is being written as they close.
    perform 1 from public.session_items si where si.session_id = s.id for update;
    update public.session_items
      set status = 'closed', closed_at = now()
      where session_id = s.id and status = 'open';
    update public.sessions set status = 'ended', ended_at = now() where id = s.id;
    v_changed := true;

  else
    raise exception 'unknown_action' using errcode = 'P0001';
  end if;

  -- Arriving on a pending question opens it (deck setting auto_open).
  -- Arriving on anything else restores its stored status untouched.
  if v_target is not null and v_auto_open then
    update public.session_items
      set status = 'open', opened_at = now()
      where session_id = s.id and position = v_target and type <> 'slide' and status = 'pending';
  end if;

  if v_changed then
    update public.sessions set state_version = state_version + 1 where id = s.id
      returning state_version into s.state_version;
  end if;

  return jsonb_build_object('stale', false, 'v', s.state_version, 'changed', v_changed);
end;
$$;

-- Stores one response (security rule 7.6), now with the student-paced rules:
-- the question must be open (all are, from start to end), the participant
-- must not have finished, and with instant feedback an answer is final,
-- because the reply to it carries the answer key.
create or replace function public.submit_response(
  p_session_id uuid,
  p_participant_id uuid,
  p_session_item_id uuid,
  p_payload jsonb,
  p_is_correct boolean
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.sessions;
  it public.session_items;
  p public.participants;
  v_existing uuid;
begin
  select * into s from public.sessions x where x.id = p_session_id;
  if not found then
    return 'session_not_found';
  end if;
  if s.status <> 'live' then
    return 'session_not_live';
  end if;

  -- Locked so that two answers from one participant cannot race each other.
  select * into p from public.participants x
    where x.id = p_participant_id and x.session_id = p_session_id
    for update;
  if not found then
    return 'not_a_participant';
  end if;

  select * into it from public.session_items si
    where si.id = p_session_item_id and si.session_id = p_session_id
    for share;
  if not found then
    return 'item_not_in_session';
  end if;
  if it.type = 'slide' then
    return 'not_a_question';
  end if;

  if s.mode = 'presenter_paced' then
    if it.position <> s.current_position then
      return 'not_current_item';
    end if;
  elsif p.finished_at is not null then
    return 'already_finished';
  end if;
  if it.status <> 'open' then
    return 'item_not_open';
  end if;

  select r.id into v_existing from public.responses r
    where r.session_item_id = it.id and r.participant_id = p_participant_id;
  if v_existing is not null and (
    coalesce((it.settings ->> 'allow_change')::boolean, true) = false
    or (s.mode = 'student_paced' and coalesce((s.settings ->> 'instant_feedback')::boolean, false))
  ) then
    return 'change_not_allowed';
  end if;

  insert into public.responses (session_id, session_item_id, participant_id, payload, is_correct)
  values (p_session_id, it.id, p_participant_id, p_payload, p_is_correct)
  on conflict (session_item_id, participant_id)
  do update set payload = excluded.payload, is_correct = excluded.is_correct;

  if s.mode = 'student_paced' then
    update public.participants set paced_position = it.position, last_seen_at = now()
      where id = p.id;
  end if;

  return 'ok';
end;
$$;

-- Everything the student-paced endpoint needs in one round trip. Server only:
-- it returns answer keys, which the route handler strips (security rule 7.4).
create function public.paced_state_raw(p_session_id uuid, p_participant_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'mode', s.mode,
      'settings', s.settings, 'state_version', s.state_version
    ),
    'participant', (
      select jsonb_build_object('finished_at', p.finished_at, 'paced_position', p.paced_position)
      from public.participants p
      where p.id = p_participant_id and p.session_id = s.id
    ),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', si.id, 'position', si.position, 'type', si.type, 'status', si.status,
          'content', si.content, 'answer_key', si.answer_key, 'settings', si.settings,
          'image_url', si.image_url, 'image_url_expires_at', si.image_url_expires_at,
          'extracted_text', si.extracted_text,
          'my_response', r.payload, 'is_correct', r.is_correct
        )
        order by si.position
      )
      from public.session_items si
      left join public.responses r
        on r.session_item_id = si.id and r.participant_id = p_participant_id
      where si.session_id = s.id
    ), '[]'::jsonb)
  )
  from public.sessions s
  where s.id = p_session_id;
$$;

revoke all on function public.paced_state_raw(uuid, uuid) from public, anon, authenticated;
grant execute on function public.paced_state_raw(uuid, uuid) to service_role;

-- The presenter's progress grid: participants by questions. Security invoker,
-- so row level security limits it to members of the session's workspace.
-- Names appear only in named sessions. Anonymous sessions store none.
create function public.session_progress(p_session_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'status', s.status,
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', si.id, 'position', si.position, 'type', si.type,
          'prompt', si.content ->> 'prompt',
          'marked', jsonb_array_length(coalesce(si.answer_key -> 'correct_option_ids', '[]'::jsonb)) > 0
        )
        order by si.position
      )
      from public.session_items si
      where si.session_id = s.id and si.type <> 'slide'
    ), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'number', p.number,
          'name', case when s.identity_mode = 'named' then p.display_name end,
          'finished', p.finished_at is not null,
          'cells', coalesce((
            select jsonb_object_agg(
              r.session_item_id,
              case
                when r.is_correct is null then 'answered'
                when r.is_correct then 'correct'
                else 'incorrect'
              end
            )
            from public.responses r
            where r.participant_id = p.id
          ), '{}'::jsonb)
        )
        order by p.number
      )
      from (
        select x.*, row_number() over (order by x.joined_at, x.id) as number
        from public.participants x
        where x.session_id = s.id
      ) p
    ), '[]'::jsonb)
  )
  from public.sessions s
  where s.id = p_session_id;
$$;

revoke all on function public.session_progress(uuid) from public, anon;
grant execute on function public.session_progress(uuid) to authenticated, service_role;
