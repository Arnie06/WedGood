-- Couples' own destinations (ADR-043 amendment, owner decision 2026-12-03).
--
-- The shared starter list stays read-only. A couple can add, edit and remove destinations
-- for their wedding only: name, aliases and the areas (towns, or a whole state/province)
-- that belong. Another wedding never sees or uses them. When a couple's destination and a
-- shared one match a place equally, the couple's wins the suggestion.
--
-- IDs: shared destinations keep slugs; a wedding's are 'w-' || uuid, and audit rows use
-- that uuid as entity_id.

alter table public.destination_regions
  add column wedding_id uuid references public.weddings (id) on delete cascade,
  add column version integer not null default 1,
  add column created_at timestamptz not null default now(),
  drop constraint destination_regions_source_check,
  add constraint destination_regions_source_check
    check (source in ('tourism_board', 'curated', 'wedding')),
  add constraint destination_regions_owner check ((wedding_id is null) = (source <> 'wedding')),
  add constraint destination_regions_wedding_id check (
    wedding_id is null
    or id ~ '^w-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
-- Towns are matched by key, but shown and edited as the couple typed them.
alter table public.destination_region_places
  add column locality_label text check (char_length(locality_label) between 1 and 120);

create unique index destination_regions_wedding_name
  on public.destination_regions (wedding_id, lower(name)) where wedding_id is not null;
create index destination_regions_wedding_idx on public.destination_regions (wedding_id);

drop policy destination_regions_read on public.destination_regions;
drop policy destination_region_places_read on public.destination_region_places;
create policy destination_regions_read on public.destination_regions
  for select to authenticated using (wedding_id is null or app_private.is_member(wedding_id));
create policy destination_region_places_read on public.destination_region_places
  for select to authenticated using (exists (
    select 1 from public.destination_regions d
     where d.id = destination_id and (d.wedding_id is null or app_private.is_member(d.wedding_id))));

-- ---------------------------------------------------------------- suggestion
drop function public.suggest_destination_region(text, text, text, text, text);

-- As before (most specific match wins; a tie is no suggestion), plus: the wedding's own
-- destinations are considered, and beat shared ones at the same level.
create function public.suggest_destination_region(
  p_wedding uuid,
  p_country text,
  p_subdivision text default null,
  p_locality text default null,
  p_place_id text default null,
  p_admin2 text default null
) returns text
language sql stable security definer set search_path = ''
as $$
  with ranked as (
    select a.destination_id,
      case when d.wedding_id is null then 1 else 0 end as scope,
      case
        when p_place_id is not null and a.place_id = p_place_id then 1
        when a.locality_key is not null and a.locality_key = app_private.place_key(p_locality)
             and a.subdivision_code = p_subdivision then 2
        when a.admin2_key is not null and a.admin2_key = app_private.place_key(p_admin2)
             and a.subdivision_code = p_subdivision then 3
        when a.locality_key is null and a.admin2_key is null and a.place_id is null
             and a.subdivision_code = p_subdivision then 4
      end as rank
    from public.destination_region_places a
    join public.destination_regions d on d.id = a.destination_id and d.active
    where a.country_code = p_country and a.suggests
      and (d.wedding_id is null
           or (d.wedding_id = p_wedding and app_private.is_member(p_wedding)))
  ), best as (
    select rank, scope from ranked where rank is not null order by rank, scope limit 1
  )
  select case when count(distinct r.destination_id) = 1 then min(r.destination_id) end
  from ranked r join best b on r.rank = b.rank and r.scope = b.scope
$$;
revoke all on function public.suggest_destination_region(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.suggest_destination_region(uuid, text, text, text, text, text) to authenticated;

-- A destination a wedding may use: shared, or its own; and active.
create function app_private.destination_usable(p_wedding uuid, p_id text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.destination_regions
                  where id = p_id and active and (wedding_id is null or wedding_id = p_wedding))
$$;
revoke all on function app_private.destination_usable(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- profile: tenant check
-- Same as 20270116090000, except a destination must be shared or the wedding's own.
create or replace function public.update_candidate_profile(
  p_wedding uuid,
  p_candidate uuid,
  p_expected_version integer,
  p_general_email text default null,
  p_contact_name text default null,
  p_contact_email text default null,
  p_max_guests integer default null,
  p_availability text default null,
  p_availability_note text default null,
  p_country_code text default null,
  p_subdivision_code text default null,
  p_locality_name text default null,
  p_locality_place_id text default null,
  p_admin2_name text default null,
  p_street_address text default null,
  p_postal_code text default null,
  p_address_source text default null,
  p_address_original text default null,
  p_address_source_url text default null,
  p_address_review_reason text default null,
  p_destination_region_id text default null,
  p_destination_source text default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.candidates%rowtype;
  v_venue public.venues%rowtype;
  v_general text := lower(nullif(btrim(coalesce(p_general_email, '')), ''));
  v_name text := nullif(regexp_replace(btrim(coalesce(p_contact_name, '')), '\s+', ' ', 'g'), '');
  v_contact text := lower(nullif(btrim(coalesce(p_contact_email, '')), ''));
  v_note text := nullif(btrim(coalesce(p_availability_note, '')), '');
  v_country text := upper(nullif(btrim(coalesce(p_country_code, '')), ''));
  v_sub text := upper(nullif(btrim(coalesce(p_subdivision_code, '')), ''));
  v_locality text := nullif(regexp_replace(btrim(coalesce(p_locality_name, '')), '\s+', ' ', 'g'), '');
  v_place text := nullif(btrim(coalesce(p_locality_place_id, '')), '');
  v_admin2 text := nullif(regexp_replace(btrim(coalesce(p_admin2_name, '')), '\s+', ' ', 'g'), '');
  v_street text := nullif(regexp_replace(btrim(coalesce(p_street_address, '')), '\s+', ' ', 'g'), '');
  v_postal text := nullif(btrim(coalesce(p_postal_code, '')), '');
  v_original text := nullif(btrim(coalesce(p_address_original, '')), '');
  v_url text := nullif(btrim(coalesce(p_address_source_url, '')), '');
  v_dest text := nullif(btrim(coalesce(p_destination_region_id, '')), '');
  v_changed text[] := '{}';
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.candidates where id = p_candidate and wedding_id = p_wedding for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.archived_at is not null or v_old.version <> p_expected_version then
    raise exception 'candidate changed, reload' using errcode = '55000';
  end if;
  if v_old.kind <> 'venue' and (p_max_guests is not null or p_availability is not null
     or v_note is not null) then
    raise exception 'venue fields apply to venues only' using errcode = '22023';
  end if;
  if v_note is not null and p_availability is null then
    raise exception 'availability note needs a status' using errcode = '22023';
  end if;
  -- Shared or this wedding's own, and active; the one already saved may stay even if retired.
  if v_dest is not null and v_dest is distinct from v_old.destination_region_id
     and not app_private.destination_usable(p_wedding, v_dest) then
    raise exception 'unknown destination' using errcode = '22023';
  end if;
  select * into v_venue from public.venues where candidate_id = p_candidate;

  if v_general is distinct from v_old.general_email then v_changed := array_append(v_changed, 'general_email'); end if;
  if v_name is distinct from v_old.contact_name or v_contact is distinct from v_old.contact_email
    then v_changed := array_append(v_changed, 'contact'); end if;
  if v_old.kind = 'venue' then
    if p_max_guests is distinct from v_venue.max_guests then v_changed := array_append(v_changed, 'max_guests'); end if;
    if p_availability is distinct from v_venue.availability or v_note is distinct from v_venue.availability_note
      then v_changed := array_append(v_changed, 'availability'); end if;
  end if;
  if (v_country, v_sub, v_locality, v_place, v_admin2, v_street, v_postal, p_address_source,
      v_original, v_url, p_address_review_reason) is distinct from
     (v_old.country_code, v_old.subdivision_code, v_old.locality_name, v_old.locality_place_id,
      v_old.admin2_name, v_old.street_address, v_old.postal_code, v_old.address_source,
      v_old.address_original, v_old.address_source_url, v_old.address_review_reason)
    then v_changed := array_append(v_changed, 'address'); end if;
  if (v_dest, p_destination_source) is distinct from
     (v_old.destination_region_id, v_old.destination_source)
    then v_changed := array_append(v_changed, 'destination'); end if;
  if coalesce(array_length(v_changed, 1), 0) = 0 then
    return v_old.version;
  end if;

  update public.candidates set general_email = v_general, contact_name = v_name,
      contact_email = v_contact, country_code = v_country, subdivision_code = v_sub,
      locality_name = v_locality, locality_place_id = v_place, admin2_name = v_admin2,
      street_address = v_street, postal_code = v_postal, address_source = p_address_source,
      address_original = v_original, address_source_url = v_url,
      address_review_reason = p_address_review_reason, destination_region_id = v_dest,
      destination_source = p_destination_source, version = version + 1
    where id = p_candidate returning version into v_version;
  if v_old.kind = 'venue' then
    update public.venues set max_guests = p_max_guests, availability = p_availability,
        availability_note = v_note
      where candidate_id = p_candidate;
  end if;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'candidate', p_candidate, 'candidate.profile_updated',
            jsonb_build_object('changed', to_jsonb(v_changed)), v_wedding.revision);
  return v_version;
end;
$$;

-- ---------------------------------------------------------------- couples' destinations
-- p_areas: [{ "country": "US", "subdivision": "US-CA" | null, "towns": ["Yountville", …] }]
-- An area with towns matches those towns; one without towns covers the whole subdivision
-- (or, with no subdivision, only says which country it is in).
create function app_private.write_destination_areas(p_id text, p_areas jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_area jsonb;
  v_country text;
  v_sub text;
  v_town text;
  v_key text;
  v_towns integer;
begin
  if jsonb_typeof(p_areas) <> 'array' or jsonb_array_length(p_areas) not between 1 and 10 then
    raise exception 'between 1 and 10 areas' using errcode = '22023';
  end if;
  delete from public.destination_region_places where destination_id = p_id;
  for v_area in select value from jsonb_array_elements(p_areas) loop
    v_country := upper(btrim(coalesce(v_area ->> 'country', '')));
    v_sub := nullif(upper(btrim(coalesce(v_area ->> 'subdivision', ''))), '');
    if v_country !~ '^[A-Z]{2}$' then
      raise exception 'area needs a country' using errcode = '22023';
    end if;
    v_towns := 0;
    if jsonb_typeof(v_area -> 'towns') = 'array' then
      if jsonb_array_length(v_area -> 'towns') > 50 then
        raise exception 'too many towns' using errcode = '22023';
      end if;
      for v_town in select value from jsonb_array_elements_text(v_area -> 'towns') loop
        v_key := app_private.place_key(v_town);
        continue when v_key is null;
        if char_length(v_key) > 120 then
          raise exception 'town name too long' using errcode = '22023';
        end if;
        if v_sub is null then
          raise exception 'towns need a state or province' using errcode = '22023';
        end if;
        insert into public.destination_region_places
            (destination_id, country_code, subdivision_code, locality_key, locality_label)
          values (p_id, v_country, v_sub, v_key, left(regexp_replace(btrim(v_town), '\s+', ' ', 'g'), 120));
        v_towns := v_towns + 1;
      end loop;
    end if;
    if v_towns = 0 then
      insert into public.destination_region_places (destination_id, country_code, subdivision_code, suggests)
        values (p_id, v_country, v_sub, v_sub is not null);
    end if;
  end loop;
end;
$$;
revoke all on function app_private.write_destination_areas(text, jsonb) from public, anon, authenticated;

-- Create (p_expected_version null; p_id is the caller's 'w-' || uuid, so a retry returns the
-- same destination) or replace (version-checked). Same capability as editing venues.
create function public.save_destination_region(
  p_wedding uuid,
  p_id text,
  p_name text,
  p_aliases text[] default '{}',
  p_areas jsonb default '[]',
  p_expected_version integer default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.destination_regions%rowtype;
  v_name text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_aliases text[];
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  if v_name is null or char_length(v_name) > 120 then
    raise exception 'name required' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct a order by a), '{}') into v_aliases
    from (select nullif(regexp_replace(btrim(x), '\s+', ' ', 'g'), '') as a
            from unnest(coalesce(p_aliases, '{}')) x) s where a is not null;
  if cardinality(v_aliases) > 20 or exists (select 1 from unnest(v_aliases) a where char_length(a) > 120) then
    raise exception 'too many or too long aliases' using errcode = '22023';
  end if;

  select * into v_old from public.destination_regions where id = p_id for update;
  if p_expected_version is null then
    if found then
      -- A retried create: the same wedding's destination comes back as it is.
      if v_old.wedding_id is distinct from p_wedding then
        raise exception 'not permitted' using errcode = '42501';
      end if;
      return v_old.version;
    end if;
    insert into public.destination_regions (id, name, aliases, source, wedding_id)
      values (p_id, v_name, v_aliases, 'wedding', p_wedding);
    perform app_private.write_destination_areas(p_id, p_areas);
    v_version := 1;
  else
    if not found or v_old.wedding_id is distinct from p_wedding then
      raise exception 'not permitted' using errcode = '42501';
    end if;
    if v_old.version <> p_expected_version then
      raise exception 'destination changed, reload' using errcode = '55000';
    end if;
    update public.destination_regions set name = v_name, aliases = v_aliases, version = version + 1
      where id = p_id returning version into v_version;
    perform app_private.write_destination_areas(p_id, p_areas);
  end if;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'destination_region', substring(p_id from 3)::uuid,
            case when p_expected_version is null then 'destination.created' else 'destination.updated' end,
            jsonb_build_object('areas', jsonb_array_length(p_areas)), v_wedding.revision);
  return v_version;
end;
$$;
revoke all on function public.save_destination_region(uuid, text, text, text[], jsonb, integer) from public, anon;
grant execute on function public.save_destination_region(uuid, text, text, text[], jsonb, integer) to authenticated;

-- Removes a wedding's destination. Venues and vendors that had it lose it in the same
-- transaction (their version moves on), and get a new suggestion on their next save.
create function public.delete_destination_region(
  p_wedding uuid,
  p_id text,
  p_expected_version integer
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.destination_regions%rowtype;
  v_cleared integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.destination_regions where id = p_id for update;
  if not found or v_old.wedding_id is distinct from p_wedding then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version <> p_expected_version then
    raise exception 'destination changed, reload' using errcode = '55000';
  end if;
  update public.candidates set destination_region_id = null, destination_source = null,
      version = version + 1
    where wedding_id = p_wedding and destination_region_id = p_id;
  get diagnostics v_cleared = row_count;
  delete from public.destination_regions where id = p_id;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'destination_region', substring(p_id from 3)::uuid,
            'destination.deleted', jsonb_build_object('cleared', v_cleared), v_wedding.revision);
  return v_cleared;
end;
$$;
revoke all on function public.delete_destination_region(uuid, text, integer) from public, anon;
grant execute on function public.delete_destination_region(uuid, text, integer) to authenticated;
