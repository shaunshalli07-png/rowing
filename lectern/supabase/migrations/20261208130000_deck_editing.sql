-- Phase 2: storage buckets and the transactional item operations used by the
-- deck editor. Insert, delete and reorder each run in one transaction, with
-- the deferred unique constraint on (deck_id, position) as the safety net
-- (build plan section 19, item 5).

-- Private buckets (security rule 7.8). Objects are written by the server with
-- the secret key only. Paths start with the workspace id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('originals', 'originals', false, 62914560, null),
  ('slides', 'slides', false, 10485760, array['image/webp'])
on conflict (id) do nothing;

-- Presenters may read (and so sign URLs for) objects in their own workspaces.
-- There are no insert, update or delete policies, and none for anon.
create policy storage_workspace_read on storage.objects
  for select to authenticated
  using (
    bucket_id in ('originals', 'slides')
    and case
      when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.is_workspace_member(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

-- Locks the deck row so that concurrent edits to one deck run one at a time.
-- Row level security applies (security invoker), so a caller who cannot see
-- the deck gets deck_not_found.
create function public.lock_deck(p_deck_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform 1 from public.decks d where d.id = p_deck_id for update;
  if not found then
    raise exception 'deck_not_found' using errcode = 'P0002';
  end if;
  update public.decks set updated_at = now() where id = p_deck_id;
end;
$$;

-- Inserts one item at a position (clamped to 0..count), shifting later items up.
create function public.deck_insert_item(
  p_deck_id uuid,
  p_position int,
  p_type text,
  p_content jsonb,
  p_answer_key jsonb default null,
  p_settings jsonb default '{}',
  p_image_path text default null,
  p_thumb_path text default null,
  p_width int default null,
  p_height int default null,
  p_extracted_text text default null
)
returns public.items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item_count int;
  target int;
  inserted public.items;
begin
  perform public.lock_deck(p_deck_id);

  select count(*) into item_count from public.items i where i.deck_id = p_deck_id;
  if item_count >= 300 then
    raise exception 'deck_full' using errcode = 'P0001';
  end if;

  target := greatest(0, least(coalesce(p_position, item_count), item_count));

  update public.items i set position = i.position + 1
  where i.deck_id = p_deck_id and i.position >= target;

  insert into public.items
    (deck_id, position, type, content, answer_key, settings,
     image_path, thumb_path, width, height, extracted_text)
  values
    (p_deck_id, target, p_type, coalesce(p_content, '{}'), p_answer_key, coalesce(p_settings, '{}'),
     p_image_path, p_thumb_path, p_width, p_height, p_extracted_text)
  returning * into inserted;

  return inserted;
end;
$$;

-- Deletes one item and closes the gap in positions. Returns the deck id.
create function public.deck_delete_item(p_item_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deck_id uuid;
  v_position int;
begin
  select i.deck_id into v_deck_id from public.items i where i.id = p_item_id;
  if v_deck_id is null then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;

  perform public.lock_deck(v_deck_id);

  delete from public.items i where i.id = p_item_id returning i.position into v_position;
  if v_position is null then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;

  update public.items i set position = i.position - 1
  where i.deck_id = v_deck_id and i.position > v_position;

  return v_deck_id;
end;
$$;

-- Rewrites positions to match the given order. The array must hold exactly
-- the deck's item ids, each once.
create function public.deck_reorder_items(p_deck_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item_count int;
  given_count int;
  distinct_count int;
  matched_count int;
begin
  perform public.lock_deck(p_deck_id);

  select count(*) into item_count from public.items i where i.deck_id = p_deck_id;
  given_count := coalesce(array_length(p_item_ids, 1), 0);
  select count(distinct x) into distinct_count from unnest(p_item_ids) as x;
  select count(*) into matched_count
  from public.items i
  where i.deck_id = p_deck_id and i.id = any (p_item_ids);

  if given_count <> item_count or distinct_count <> item_count or matched_count <> item_count then
    raise exception 'order_mismatch' using errcode = 'P0001';
  end if;

  update public.items i set position = o.ord - 1
  from unnest(p_item_ids) with ordinality as o (id, ord)
  where i.id = o.id and i.deck_id = p_deck_id and i.position <> o.ord - 1;
end;
$$;

revoke all on function public.lock_deck(uuid) from public, anon;
revoke all on function public.deck_insert_item(uuid, int, text, jsonb, jsonb, jsonb, text, text, int, int, text) from public, anon;
revoke all on function public.deck_delete_item(uuid) from public, anon;
revoke all on function public.deck_reorder_items(uuid, uuid[]) from public, anon;

grant execute on function public.lock_deck(uuid) to authenticated, service_role;
grant execute on function public.deck_insert_item(uuid, int, text, jsonb, jsonb, jsonb, text, text, int, int, text) to authenticated, service_role;
grant execute on function public.deck_delete_item(uuid) to authenticated, service_role;
grant execute on function public.deck_reorder_items(uuid, uuid[]) to authenticated, service_role;
