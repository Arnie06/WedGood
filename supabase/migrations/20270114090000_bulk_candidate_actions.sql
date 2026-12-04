-- ADR-040: bulk actions on saved venues and vendors. One call, one transaction: every picked
-- record changes, or none does. The rules mirror src/domain/candidates/bulk.ts (planBulk):
--   * stage: open stages only; booked and cancelled records are skipped, never moved.
--   * category: a venue's free-text type (null clears) or a vendor's job (never 'venue').
--   * favorite: like the single toggle, no version check (setting a flag twice is the same).
--   * remove: archives; booked records are skipped.
-- A record already as asked is "unchanged" before its version is checked, so a retry of a
-- batch that already applied is a no-op instead of a "reload" error.
create function public.bulk_update_candidates(
  p_wedding uuid, p_kind text, p_items jsonb, p_action text, p_value text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_count integer;
  v_ids uuid[];
  v_item record;
  v_row public.candidates%rowtype;
  v_category text;
  v_favorite boolean;
  v_changed integer := 0;
  v_unchanged integer := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);

  if p_kind is null or p_kind not in ('venue', 'vendor')
     or p_action is null or p_action not in ('stage', 'category', 'favorite', 'remove')
     or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'invalid bulk action' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count < 1 or v_count > 500 then
    raise exception 'invalid bulk action' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
     where jsonb_typeof(e) <> 'object'
        or (e->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or (e->>'version') !~ '^[0-9]{1,9}$'
  ) then
    raise exception 'invalid bulk action' using errcode = '22023';
  end if;
  select array_agg(distinct (e->>'id')::uuid) into v_ids from jsonb_array_elements(p_items) e;
  if cardinality(v_ids) <> v_count then
    raise exception 'invalid bulk action' using errcode = '22023';
  end if;

  if p_action = 'stage' then
    if p_value is null or p_value not in ('saved', 'contacted', 'proposal_received', 'considering', 'declined') then
      raise exception 'stage not available' using errcode = '22023';
    end if;
  elsif p_action = 'category' then
    if p_kind = 'vendor' then
      v_category := p_value;
      if v_category is null or v_category not in (
        'photographer', 'videographer', 'caterer', 'florist', 'music', 'planner', 'bakery',
        'attire', 'beauty', 'rentals', 'officiant', 'transportation', 'stationery', 'other'
      ) then
        raise exception 'invalid category' using errcode = '22023';
      end if;
    else
      v_category := nullif(btrim(coalesce(p_value, '')), '');
      if not app_private.valid_collection_category(v_category) then
        raise exception 'invalid category' using errcode = '22023';
      end if;
    end if;
  elsif p_action = 'favorite' then
    if p_value is null or p_value not in ('true', 'false') then
      raise exception 'invalid favorite' using errcode = '22023';
    end if;
    v_favorite := p_value = 'true';
  end if;

  -- Every id must be this wedding's record of this kind; lock them in a fixed order.
  perform 1 from public.candidates
    where id = any (v_ids) and wedding_id = p_wedding and kind = p_kind
    order by id for update;
  if (select count(*) from public.candidates
       where id = any (v_ids) and wedding_id = p_wedding and kind = p_kind) <> v_count then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  for v_item in
    select (e->>'id')::uuid as id, (e->>'version')::integer as version
      from jsonb_array_elements(p_items) e order by 1
  loop
    select * into v_row from public.candidates where id = v_item.id;

    if v_row.archived_at is not null then
      if p_action = 'remove' then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;
      raise exception 'candidate changed, reload' using errcode = '55000';
    end if;

    if p_action = 'stage' then
      if v_row.stage in ('booked', 'cancelled') then
        v_skipped := v_skipped || jsonb_build_object('id', v_row.id, 'reason', v_row.stage);
        continue;
      end if;
      if v_row.stage = p_value then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;
    elsif p_action = 'category' then
      if (p_kind = 'venue' and v_row.venue_category is not distinct from v_category)
         or (p_kind = 'vendor' and v_row.category = v_category) then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;
    elsif p_action = 'favorite' then
      if v_row.is_favorite = v_favorite then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;
    elsif p_action = 'remove' then
      if v_row.stage = 'booked' then
        v_skipped := v_skipped || jsonb_build_object('id', v_row.id, 'reason', 'booked');
        continue;
      end if;
    end if;

    if p_action <> 'favorite' and v_row.version <> v_item.version then
      raise exception 'candidate changed, reload' using errcode = '55000';
    end if;

    if p_action = 'stage' then
      update public.candidates set stage = p_value, stage_changed_at = now(), version = version + 1
        where id = v_row.id;
      insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
        values (p_wedding, v_user, 'candidate', v_row.id, 'candidate.stage_changed',
                jsonb_build_object('from', v_row.stage, 'to', p_value, 'bulk', true), v_wedding.revision);
    elsif p_action = 'category' and p_kind = 'venue' then
      update public.candidates set venue_category = v_category, version = version + 1 where id = v_row.id;
      insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
        values (p_wedding, v_user, 'candidate', v_row.id, 'candidate.presentation_updated',
                jsonb_build_object('bulk', true), v_wedding.revision);
    elsif p_action = 'category' then
      update public.candidates set category = v_category, version = version + 1 where id = v_row.id;
      insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
        values (p_wedding, v_user, 'candidate', v_row.id, 'candidate.updated',
                jsonb_build_object('changed', jsonb_build_array('category'), 'bulk', true), v_wedding.revision);
    elsif p_action = 'favorite' then
      update public.candidates set is_favorite = v_favorite, version = version + 1 where id = v_row.id;
      insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
        values (p_wedding, v_user, 'candidate', v_row.id,
                case when v_favorite then 'candidate.favorited' else 'candidate.unfavorited' end,
                jsonb_build_object('bulk', true), v_wedding.revision);
    else
      update public.candidates set archived_at = now(), version = version + 1 where id = v_row.id;
      insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
        values (p_wedding, v_user, 'candidate', v_row.id, 'candidate.archived',
                jsonb_build_object('bulk', true), v_wedding.revision);
    end if;
    v_changed := v_changed + 1;
  end loop;

  return jsonb_build_object('changed', v_changed, 'unchanged', v_unchanged, 'skipped', v_skipped);
end;
$$;
revoke all on function public.bulk_update_candidates(uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.bulk_update_candidates(uuid, text, jsonb, text, text) to authenticated;
