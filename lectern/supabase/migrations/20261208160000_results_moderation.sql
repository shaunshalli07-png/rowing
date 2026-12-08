-- Phase 5: results for every question type, with moderation (build plan
-- sections 9.3 and 11). A presenter can hide a free text answer or a word
-- from a word cloud. Hidden entries are left out of everything sent to
-- participants and the projector.

alter table public.responses add column hidden boolean not null default false;
-- Word cloud only: the words (lower case, trimmed) the presenter has hidden.
alter table public.session_items add column hidden_words text[] not null default '{}';

drop function public.item_results(uuid);

-- Aggregated results for one item. With p_include_hidden (the presenter
-- console only) hidden entries are returned too, each marked as hidden.
create function public.item_results(p_session_item_id uuid, p_include_hidden boolean default false)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_type text;
  v_hidden_words text[];
  v_total int;
begin
  select si.type, si.hidden_words into v_type, v_hidden_words
  from public.session_items si where si.id = p_session_item_id;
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
        select jsonb_agg(
          case when p_include_hidden
            then jsonb_build_object('text', t.word, 'n', t.n, 'hidden', t.word = any (v_hidden_words))
            else jsonb_build_object('text', t.word, 'n', t.n)
          end
          order by t.n desc, t.word
        )
        from (
          -- One participant counts once per word, however they typed it.
          select w.word, count(distinct r.participant_id) as n
          from public.responses r
          cross join lateral (
            select lower(btrim(regexp_replace(e.entry, '\s+', ' ', 'g'))) as word
            from jsonb_array_elements_text(r.payload -> 'entries') as e (entry)
          ) w
          where r.session_item_id = p_session_item_id
            and w.word <> ''
            and (p_include_hidden or not (w.word = any (v_hidden_words)))
          group by w.word
          order by n desc, w.word
          limit 60
        ) t
      ), '[]'::jsonb)
    );

  elsif v_type = 'free_text' then
    return jsonb_build_object(
      'total', v_total,
      'entries', coalesce((
        select jsonb_agg(
          case when p_include_hidden
            then jsonb_build_object('id', t.id, 'text', t.text, 'hidden', t.hidden)
            else jsonb_build_object('id', t.id, 'text', t.text)
          end
          order by t.created_at desc, t.id
        )
        from (
          select r.id, r.payload ->> 'text' as text, r.hidden, r.created_at
          from public.responses r
          where r.session_item_id = p_session_item_id
            and (p_include_hidden or not r.hidden)
          order by r.created_at desc, r.id
          limit 200
        ) t
      ), '[]'::jsonb)
    );
  end if;
  return jsonb_build_object('total', v_total);
end;
$$;
revoke all on function public.item_results(uuid, boolean) from public, anon;
grant execute on function public.item_results(uuid, boolean) to authenticated, service_role;

-- Hides or shows one free text answer (p_response_id) or one word of a word
-- cloud (p_word). Presenters cannot update responses directly, so this runs
-- as the definer and checks access itself. The version moves on so that
-- every screen fetches the change.
create function public.moderate_entry(
  p_session_id uuid,
  p_session_item_id uuid,
  p_hidden boolean,
  p_response_id uuid default null,
  p_word text default null
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_word text := lower(btrim(regexp_replace(coalesce(p_word, ''), '\s+', ' ', 'g')));
  v_version int;
begin
  if not public.can_access_session(p_session_id) then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;
  select si.type into v_type from public.session_items si
    where si.id = p_session_item_id and si.session_id = p_session_id
    for update;
  if v_type is null then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;

  if v_type = 'free_text' and p_response_id is not null then
    update public.responses set hidden = p_hidden
      where id = p_response_id and session_item_id = p_session_item_id;
    if not found then
      raise exception 'item_not_found' using errcode = 'P0002';
    end if;
  elsif v_type = 'word_cloud' and v_word <> '' then
    update public.session_items
      set hidden_words = case
        when p_hidden then array(select distinct unnest(hidden_words || v_word))
        else array_remove(hidden_words, v_word)
      end
      where id = p_session_item_id;
  else
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;

  update public.sessions set state_version = state_version + 1 where id = p_session_id
    returning state_version into v_version;
  return v_version;
end;
$$;
revoke all on function public.moderate_entry(uuid, uuid, boolean, uuid, text) from public, anon;
grant execute on function public.moderate_entry(uuid, uuid, boolean, uuid, text)
  to authenticated, service_role;
