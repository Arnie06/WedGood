-- Private planning details and visual organization for existing saved records.
create function app_private.valid_collection_category(p_category text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_category is null or (
    p_category = btrim(p_category)
    and char_length(p_category) between 1 and 60
    and p_category !~ '[[:cntrl:]]'
    and p_category ~ '[^[:space:]]'
  );
$$;
revoke all on function app_private.valid_collection_category(text) from public, anon, authenticated;

alter table public.weddings
  add column nearest_airport text check (
    nearest_airport is null or (char_length(nearest_airport) between 1 and 120
      and nearest_airport = btrim(nearest_airport) and nearest_airport !~ '[[:cntrl:]]')
  ),
  add column airport_travel_minutes integer check (airport_travel_minutes between 0 and 1440),
  add column airport_distance_miles numeric check (
    airport_distance_miles between 0 and 2000 and airport_distance_miles = round(airport_distance_miles, 1)
  );

create function public.update_wedding_airport(
  p_wedding uuid, p_expected_version integer, p_airport text default null,
  p_minutes integer default null, p_miles numeric default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_old public.weddings%rowtype;
  v_version integer;
  v_airport text := nullif(btrim(p_airport), '');
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  select * into v_old from public.weddings where id = p_wedding for update;
  if not found or not app_private.has_role(
    p_wedding, array['owner', 'partner']::public.membership_role[]
  ) then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if p_expected_version is distinct from v_old.version then
    raise exception 'wedding changed, reload' using errcode = '55000';
  end if;
  if v_airport is not distinct from v_old.nearest_airport
     and p_minutes is not distinct from v_old.airport_travel_minutes
     and p_miles is not distinct from v_old.airport_distance_miles then
    return v_old.version;
  end if;
  update public.weddings set nearest_airport = v_airport, airport_travel_minutes = p_minutes,
    airport_distance_miles = p_miles, version = version + 1, revision = revision + 1
    where id = p_wedding returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'wedding', p_wedding, 'wedding.airport_updated', v_old.revision + 1);
  return v_version;
end;
$$;
revoke all on function public.update_wedding_airport(uuid, integer, text, integer, numeric) from public, anon;
grant execute on function public.update_wedding_airport(uuid, integer, text, integer, numeric) to authenticated;

alter table public.design_items add unique (wedding_id, board_id, id);
alter table public.design_boards
  add column category text check (app_private.valid_collection_category(category)),
  add column cover_item_id uuid,
  add foreign key (wedding_id, id, cover_item_id)
    references public.design_items (wedding_id, board_id, id) on delete set null (cover_item_id);

drop function public.create_design_board(uuid, text, text, text[], text);
drop function public.update_design_board(uuid, uuid, integer, text, text, text[]);
create function public.create_design_board(
  p_wedding uuid,
  p_title text,
  p_description text default null,
  p_palette text[] default '{}',
  p_idempotency_key text default null,
  p_category text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_palette text[] := coalesce(p_palette, '{}');
  v_category text := nullif(btrim(p_category), '');
  v_hash text;
  v_prior uuid;
  v_id uuid;
begin
  v_wedding := app_private.lock_wedding_for_plan(p_wedding);
  if char_length(v_title) not between 1 and 120
     or char_length(coalesce(v_desc, 'x')) > 1000
     or not app_private.valid_palette(v_palette)
     or not app_private.valid_collection_category(v_category) then
    raise exception 'invalid board' using errcode = '22023';
  end if;
  if p_idempotency_key is not null then
    v_hash := md5(concat_ws('|', v_title, coalesce(v_desc, ''), array_to_string(v_palette, ',')));
    if v_category is not null then
      v_hash := md5(v_hash || '|' || v_category);
    end if;
    v_prior := app_private.idem_claim(v_user, 'create_design_board:' || p_wedding::text, p_idempotency_key, v_hash);
    if v_prior is not null then
      return v_prior;
    end if;
  end if;
  if (select count(*) from public.design_boards where wedding_id = p_wedding and archived_at is null) >= 50 then
    raise exception 'too many boards' using errcode = '54000';
  end if;
  insert into public.design_boards (wedding_id, title, description, palette, category, created_by)
    values (p_wedding, v_title, v_desc, v_palette, v_category, v_user)
    returning id into v_id;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'design_board', v_id, 'design_board.created', '{}'::jsonb, v_wedding.revision);
  if p_idempotency_key is not null then
    perform app_private.idem_done(v_user, 'create_design_board:' || p_wedding::text, p_idempotency_key, v_id);
  end if;
  return v_id;
end;
$$;

create function public.update_design_board(
  p_wedding uuid,
  p_board uuid,
  p_expected_version integer,
  p_title text,
  p_description text default null,
  p_palette text[] default '{}',
  p_category text default null,
  p_cover_item uuid default null,
  p_update_presentation boolean default false
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_palette text[] := coalesce(p_palette, '{}');
  v_category text := nullif(btrim(p_category), '');
  v_old public.design_boards%rowtype;
  v_cover uuid := p_cover_item;
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_plan(p_wedding);
  select * into v_old from public.design_boards where id = p_board and wedding_id = p_wedding for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version <> p_expected_version or v_old.archived_at is not null then
    raise exception 'board changed, reload' using errcode = '55000';
  end if;
  if char_length(v_title) not between 1 and 120
     or char_length(coalesce(v_desc, 'x')) > 1000
     or not app_private.valid_palette(v_palette)
     or not app_private.valid_collection_category(v_category) then
    raise exception 'invalid board' using errcode = '22023';
  end if;
  if not coalesce(p_update_presentation, false) then
    v_category := v_old.category;
    v_cover := v_old.cover_item_id;
  end if;
  if v_cover is not null and not exists (
    select 1 from public.design_items
      where id = v_cover and wedding_id = p_wedding and board_id = p_board
        and kind = 'image' and status = 'ready'
  ) then
    raise exception 'invalid board cover' using errcode = '22023';
  end if;
  if v_title = v_old.title and v_desc is not distinct from v_old.description
     and v_palette = v_old.palette and v_category is not distinct from v_old.category
     and v_cover is not distinct from v_old.cover_item_id then
    return v_old.version;
  end if;
  update public.design_boards
    set title = v_title, description = v_desc, palette = v_palette, category = v_category,
        cover_item_id = v_cover, version = version + 1
    where id = p_board returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'design_board', p_board, 'design_board.updated',
            jsonb_build_object('fields', to_jsonb(array_remove(array[
              case when v_old.title <> v_title then 'title' end,
              case when v_old.description is distinct from v_desc then 'description' end,
              case when v_old.palette <> v_palette then 'palette' end,
              case when v_old.category is distinct from v_category then 'category' end,
              case when v_old.cover_item_id is distinct from v_cover then 'cover' end], null))), v_wedding.revision);
  return v_version;
end;
$$;

revoke all on function public.create_design_board(uuid, text, text, text[], text, text) from public, anon;
revoke all on function public.update_design_board(uuid, uuid, integer, text, text, text[], text, uuid, boolean) from public, anon;
grant execute on function public.create_design_board(uuid, text, text, text[], text, text) to authenticated;
grant execute on function public.update_design_board(uuid, uuid, integer, text, text, text[], text, uuid, boolean) to authenticated;

alter table public.candidates
  add column venue_category text check (
    venue_category is null or (kind = 'venue' and app_private.valid_collection_category(venue_category))
  ),
  add column venue_photo_key text unique check (venue_photo_key is null or kind = 'venue');

-- The upload itself is server-only. One current image is readable per active venue.
create policy wedding_design_select_venue_photo on storage.objects
  for select to authenticated using (
    bucket_id = 'wedding-design' and exists (
      select 1 from public.candidates c
      where c.kind = 'venue' and c.archived_at is null and app_private.is_member(c.wedding_id)
        and objects.name = c.venue_photo_key
    )
  );

create function public.update_venue_presentation(
  p_wedding uuid, p_candidate uuid, p_expected_version integer,
  p_category text default null, p_photo uuid default null, p_remove_photo boolean default false
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.candidates%rowtype;
  v_category text := nullif(btrim(p_category), '');
  v_photo text;
  -- A retired object cannot be reattached during asynchronous cleanup.
  v_new_key text := p_wedding::text || '/venues/' || p_candidate::text || '/'
                    || p_expected_version::text || '/' || p_photo::text;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.candidates
    where wedding_id = p_wedding and id = p_candidate and kind = 'venue' and archived_at is null
    for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version is distinct from p_expected_version then
    raise exception 'venue changed, reload' using errcode = '55000';
  end if;
  if not app_private.valid_collection_category(v_category) or (
    p_photo is not null and (
      coalesce(p_remove_photo, false) or not exists (
        select 1 from storage.objects where bucket_id = 'wedding-design' and name = v_new_key
      )
    )
  ) then
    raise exception 'invalid venue photo or category' using errcode = '22023';
  end if;
  v_photo := case when p_remove_photo then null else coalesce(v_new_key, v_old.venue_photo_key) end;
  if v_category is not distinct from v_old.venue_category and v_photo is not distinct from v_old.venue_photo_key then
    return null;
  end if;
  update public.candidates set venue_category = v_category, venue_photo_key = v_photo, version = version + 1
    where id = p_candidate;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'candidate', p_candidate, 'candidate.venue_presentation_updated', v_wedding.revision);
  if v_photo is distinct from v_old.venue_photo_key then
    return v_prefix || v_old.venue_photo_key::text;
  end if;
  return null;
end;
$$;
revoke all on function public.update_venue_presentation(uuid, uuid, integer, text, uuid, boolean) from public, anon;
grant execute on function public.update_venue_presentation(uuid, uuid, integer, text, uuid, boolean) to authenticated;
