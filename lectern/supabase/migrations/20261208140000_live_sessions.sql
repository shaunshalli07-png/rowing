-- Phase 3: live session functions (build plan sections 5, 7, 8 and 9.3).

-- Creates a session from a deck: one transaction that inserts the session row
-- and copies every item into session_items, so later deck edits never alter
-- past results. Security invoker: row level security decides whose deck.
-- The caller supplies the join code and retries on a unique violation.
create function public.create_session(p_deck_id uuid, p_join_code text)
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

  insert into public.sessions (workspace_id, deck_id, created_by, title, join_code, identity_mode, settings)
  values (
    v_deck.workspace_id,
    v_deck.id,
    (select auth.uid()),
    v_deck.title,
    p_join_code,
    coalesce(nullif(v_deck.settings ->> 'default_identity_mode', ''), 'anonymous'),
    jsonb_build_object(
      'auto_open', coalesce((v_deck.settings ->> 'auto_open')::boolean, true),
      'allow_scroll_back', true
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

-- Applies one presenter action (section 5.4). Checks ownership through row
-- level security, checks the version, applies the change and increments
-- state_version, all in one transaction. On a version mismatch nothing is
-- applied and stale is true, which makes double clicks harmless.
create function public.session_apply_action(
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

  select count(*) into v_total from public.session_items si where si.session_id = s.id;
  v_auto_open := coalesce((s.settings ->> 'auto_open')::boolean, true);

  if p_action = 'start' then
    if s.status <> 'lobby' then
      raise exception 'invalid_action' using errcode = 'P0001';
    end if;
    update public.sessions
      set status = 'live', started_at = now(), current_position = 0, max_position_reached = 0
      where id = s.id;
    v_target := 0;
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

-- Aggregated results for one item (section 9.3). Security invoker: presenters
-- reach it through row level security, the server through the secret key.
create function public.item_results(p_session_item_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_type text;
  v_total int;
begin
  select si.type into v_type from public.session_items si where si.id = p_session_item_id;
  if v_type is null then
    return null;
  end if;
  select count(*) into v_total from public.responses r where r.session_item_id = p_session_item_id;

  if v_type in ('mcq', 'multi') then
    return jsonb_build_object(
      'total', v_total,
      'counts', coalesce((
        select jsonb_object_agg(t.option_id, t.n)
        from (
          select o.option_id, count(*) as n
          from public.responses r
          cross join lateral jsonb_array_elements_text(r.payload -> 'option_ids') as o (option_id)
          where r.session_item_id = p_session_item_id
          group by o.option_id
        ) t
      ), '{}'::jsonb)
    );
  elsif v_type = 'rating' then
    return jsonb_build_object(
      'total', v_total,
      'mean', (
        select round(avg((r.payload ->> 'value')::numeric), 2)
        from public.responses r where r.session_item_id = p_session_item_id
      ),
      'counts', coalesce((
        select jsonb_object_agg(t.value, t.n)
        from (
          select r.payload ->> 'value' as value, count(*) as n
          from public.responses r
          where r.session_item_id = p_session_item_id
          group by 1
        ) t
      ), '{}'::jsonb)
    );
  elsif v_type = 'word_cloud' then
    return jsonb_build_object(
      'total', v_total,
      'words', coalesce((
        select jsonb_agg(jsonb_build_object('text', t.word, 'n', t.n) order by t.n desc, t.word)
        from (
          select lower(btrim(e.entry)) as word, count(*) as n
          from public.responses r
          cross join lateral jsonb_array_elements_text(r.payload -> 'entries') as e (entry)
          where r.session_item_id = p_session_item_id
          group by 1
          order by n desc, word
          limit 60
        ) t
      ), '[]'::jsonb)
    );
  elsif v_type = 'free_text' then
    return jsonb_build_object(
      'total', v_total,
      'entries', coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'text', t.text) order by t.updated_at desc)
        from (
          select r.id, r.payload ->> 'text' as text, r.updated_at
          from public.responses r
          where r.session_item_id = p_session_item_id
          order by r.updated_at desc
          limit 200
        ) t
      ), '[]'::jsonb)
    );
  end if;
  return jsonb_build_object('total', v_total);
end;
$$;

-- Everything the participant state endpoint needs, in one round trip
-- (section 19, item 2). Server only: it returns the answer key, which the
-- route handler strips unless the item is revealed (security rule 7.4).
create function public.participant_state_raw(p_session_id uuid, p_participant_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'participant_exists', exists (
      select 1 from public.participants p
      where p.id = p_participant_id and p.session_id = s.id
    ),
    'session', jsonb_build_object(
      'id', s.id, 'title', s.title, 'status', s.status, 'mode', s.mode,
      'identity_mode', s.identity_mode, 'settings', s.settings,
      'current_position', s.current_position, 'state_version', s.state_version
    ),
    'total', (select count(*) from public.session_items si where si.session_id = s.id),
    'item', (
      select jsonb_build_object(
        'id', si.id, 'type', si.type, 'status', si.status, 'content', si.content,
        'answer_key', si.answer_key, 'settings', si.settings,
        'image_url', si.image_url, 'image_url_expires_at', si.image_url_expires_at,
        'extracted_text', si.extracted_text,
        'my_response', (
          select r.payload from public.responses r
          where r.session_item_id = si.id and r.participant_id = p_participant_id
        ),
        'flagged_lost', exists (
          select 1 from public.confusion_flags f
          where f.session_item_id = si.id and f.participant_id = p_participant_id
        ),
        'results', case when si.status = 'revealed' then public.item_results(si.id) end
      )
      from public.session_items si
      where si.session_id = s.id and si.position = s.current_position and s.status = 'live'
    ),
    'next', (
      select jsonb_build_object('type', si.type, 'image_url', si.image_url)
      from public.session_items si
      where si.session_id = s.id and si.position = s.current_position + 1 and s.status = 'live'
    )
  )
  from public.sessions s
  where s.id = p_session_id;
$$;

-- Stores one response. The state checks (security rule 7.6) run here, in the
-- same transaction as the write and with the item row locked, so an answer
-- cannot slip in as the presenter closes the question. Payload shape and
-- option ids are validated by the route handler before this is called.
create function public.submit_response(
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
  v_existing uuid;
begin
  select * into s from public.sessions x where x.id = p_session_id;
  if not found then
    return 'session_not_found';
  end if;
  if s.status <> 'live' then
    return 'session_not_live';
  end if;

  if not exists (
    select 1 from public.participants p
    where p.id = p_participant_id and p.session_id = p_session_id
  ) then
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
    if it.status <> 'open' then
      return 'item_not_open';
    end if;
  end if;

  select r.id into v_existing from public.responses r
    where r.session_item_id = it.id and r.participant_id = p_participant_id;
  if v_existing is not null and coalesce((it.settings ->> 'allow_change')::boolean, true) = false then
    return 'change_not_allowed';
  end if;

  insert into public.responses (session_id, session_item_id, participant_id, payload, is_correct)
  values (p_session_id, it.id, p_participant_id, p_payload, p_is_correct)
  on conflict (session_item_id, participant_id)
  do update set payload = excluded.payload, is_correct = excluded.is_correct;

  return 'ok';
end;
$$;

revoke all on function public.create_session(uuid, text) from public, anon;
revoke all on function public.session_apply_action(uuid, text, int, int) from public, anon;
revoke all on function public.item_results(uuid) from public, anon;
revoke all on function public.participant_state_raw(uuid, uuid) from public, anon, authenticated;
revoke all on function public.submit_response(uuid, uuid, uuid, jsonb, boolean) from public, anon, authenticated;

grant execute on function public.create_session(uuid, text) to authenticated, service_role;
grant execute on function public.session_apply_action(uuid, text, int, int) to authenticated, service_role;
grant execute on function public.item_results(uuid) to authenticated, service_role;
grant execute on function public.participant_state_raw(uuid, uuid) to service_role;
grant execute on function public.submit_response(uuid, uuid, uuid, jsonb, boolean) to service_role;

-- Stores freshly signed slide URLs for a session in one statement
-- (security rule 7.8). p_urls is a JSON object of session item id to URL.
create function public.set_session_image_urls(
  p_session_id uuid,
  p_urls jsonb,
  p_expires_at timestamptz
)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.session_items si
  set image_url = u.value, image_url_expires_at = p_expires_at
  from jsonb_each_text(p_urls) as u (key, value)
  where si.session_id = p_session_id and si.id = u.key::uuid;
$$;

revoke all on function public.set_session_image_urls(uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.set_session_image_urls(uuid, jsonb, timestamptz) to service_role;
