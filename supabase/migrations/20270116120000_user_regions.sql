-- Regions are wholly couple-managed (ADR-043 amendment 2, owner decision 2026-12-03).
--
-- Removed: the shared starter list of destinations, the areas that matched towns to them,
-- and every automatic suggestion. What is kept: the location fields (address, city, postal
-- code, state/province, country) and filling them from a website or by hand.
--
-- A region is now just a name a couple gives a group of places ("Wine country"), chosen by
-- hand on each venue or vendor. It belongs to one wedding; a composite foreign key makes it
-- impossible for a venue to point at another wedding's region.
--
-- Existing data: regions a couple made keep their id (the uuid inside 'w-<uuid>') and stay
-- on the venues that had them. Starter-list regions are removed from venues (their version
-- moves on) and deleted.

-- ---------------------------------------------------------------- new table
create table public.regions (
  id uuid primary key default gen_random_uuid(),
  wedding_id uuid not null references public.weddings (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120 and name = btrim(name)),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (wedding_id, id)
);
create unique index regions_wedding_name on public.regions (wedding_id, lower(name));
create trigger regions_touch before update on public.regions
  for each row execute function app_private.touch_updated_at();

alter table public.regions enable row level security;
revoke all on public.regions from anon, authenticated;
grant select on public.regions to authenticated;
create policy regions_read_members on public.regions
  for select to authenticated using (app_private.is_member(wedding_id));

insert into public.regions (id, wedding_id, name, version, created_at)
select substring(id from 3)::uuid, wedding_id, name, version, created_at
  from public.destination_regions where wedding_id is not null;

-- ---------------------------------------------------------------- candidates
alter table public.candidates add column region_id uuid;
update public.candidates c
   set region_id = substring(c.destination_region_id from 3)::uuid
  from public.destination_regions d
 where d.id = c.destination_region_id and d.wedding_id = c.wedding_id;
-- Starter-list regions come off the venues that had them.
update public.candidates set version = version + 1
 where destination_region_id is not null and region_id is null;

alter table public.candidates
  drop constraint candidates_destination_source,
  drop column destination_region_id,
  drop column destination_source,
  add constraint candidates_region_fk foreign key (wedding_id, region_id)
    references public.regions (wedding_id, id);
drop index if exists candidates_destination_idx;
create index candidates_region_idx on public.candidates (wedding_id, region_id);

-- ---------------------------------------------------------------- old catalog
drop function public.suggest_destination_region(uuid, text, text, text, text, text);
drop function public.save_destination_region(uuid, text, text, text[], jsonb, integer);
drop function public.delete_destination_region(uuid, text, integer);
drop function app_private.write_destination_areas(text, jsonb);
drop function app_private.destination_usable(uuid, text);
drop table public.destination_region_places;
drop table public.destination_regions;

-- ---------------------------------------------------------------- region writes
-- Create: the caller picks the id, so a retried create returns the same region.
create function public.create_region(p_wedding uuid, p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_name text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_old public.regions%rowtype;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.regions where id = p_id;
  if found then
    if v_old.wedding_id <> p_wedding then
      raise exception 'not permitted' using errcode = '42501';
    end if;
    return v_old.id;
  end if;
  if v_name is null or char_length(v_name) > 120 then
    raise exception 'name required' using errcode = '22023';
  end if;
  insert into public.regions (id, wedding_id, name) values (p_id, p_wedding, v_name);
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'region', p_id, 'region.created', '{}'::jsonb, v_wedding.revision);
  return p_id;
end;
$$;
revoke all on function public.create_region(uuid, uuid, text) from public, anon;
grant execute on function public.create_region(uuid, uuid, text) to authenticated;

create function public.rename_region(
  p_wedding uuid, p_id uuid, p_expected_version integer, p_name text
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_name text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_old public.regions%rowtype;
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.regions where id = p_id and wedding_id = p_wedding for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version <> p_expected_version then
    raise exception 'region changed, reload' using errcode = '55000';
  end if;
  if v_name is null or char_length(v_name) > 120 then
    raise exception 'name required' using errcode = '22023';
  end if;
  if v_name = v_old.name then
    return v_old.version;
  end if;
  update public.regions set name = v_name, version = version + 1 where id = p_id
    returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'region', p_id, 'region.renamed', '{}'::jsonb, v_wedding.revision);
  return v_version;
end;
$$;
revoke all on function public.rename_region(uuid, uuid, integer, text) from public, anon;
grant execute on function public.rename_region(uuid, uuid, integer, text) to authenticated;

-- Removes a region; the wedding's venues and vendors that had it lose it in the same
-- transaction (their version moves on). Returns how many lost it.
create function public.delete_region(p_wedding uuid, p_id uuid, p_expected_version integer)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.regions%rowtype;
  v_cleared integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.regions where id = p_id and wedding_id = p_wedding for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version <> p_expected_version then
    raise exception 'region changed, reload' using errcode = '55000';
  end if;
  update public.candidates set region_id = null, version = version + 1
    where wedding_id = p_wedding and region_id = p_id;
  get diagnostics v_cleared = row_count;
  delete from public.regions where id = p_id;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'region', p_id, 'region.deleted',
            jsonb_build_object('cleared', v_cleared), v_wedding.revision);
  return v_cleared;
end;
$$;
revoke all on function public.delete_region(uuid, uuid, integer) from public, anon;
grant execute on function public.delete_region(uuid, uuid, integer) to authenticated;

-- ---------------------------------------------------------------- profile writes
drop function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text);
drop function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text);
drop function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text);

-- Full replacement of the profile fields, guarded by the caller's version. Venue-only
-- fields must be null for vendors; location and region apply to both. The region must be
-- this wedding's (the composite foreign key refuses any other with 23503). Audit records
-- which groups changed, never addresses or emails.
create function public.update_candidate_profile(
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
  p_region_id uuid default null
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
  if p_region_id is distinct from v_old.region_id then v_changed := array_append(v_changed, 'region'); end if;
  if coalesce(array_length(v_changed, 1), 0) = 0 then
    return v_old.version;
  end if;

  update public.candidates set general_email = v_general, contact_name = v_name,
      contact_email = v_contact, country_code = v_country, subdivision_code = v_sub,
      locality_name = v_locality, locality_place_id = v_place, admin2_name = v_admin2,
      street_address = v_street, postal_code = v_postal, address_source = p_address_source,
      address_original = v_original, address_source_url = v_url,
      address_review_reason = p_address_review_reason, region_id = p_region_id,
      version = version + 1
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
revoke all on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) to authenticated;

create function public.save_candidate_details(
  p_wedding uuid,
  p_candidate uuid,
  p_expected_version integer,
  p_category text,
  p_name text,
  p_source_url text default null,
  p_source_checked_on date default null,
  p_location text default null,
  p_pricing_display text default null,
  p_price_minor bigint default null,
  p_price_basis text default null,
  p_notes text default null,
  p_seated_capacity integer default null,
  p_ceremony_capacity integer default null,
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
  p_region_id uuid default null
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_version integer;
begin
  v_version := public.update_candidate(p_wedding, p_candidate, p_expected_version, p_category, p_name,
    p_source_url, p_source_checked_on, p_location, p_pricing_display, p_price_minor, p_price_basis,
    p_notes, p_seated_capacity, p_ceremony_capacity);
  return public.update_candidate_profile(p_wedding, p_candidate, v_version, p_general_email,
    p_contact_name, p_contact_email, p_max_guests, p_availability, p_availability_note,
    p_country_code, p_subdivision_code, p_locality_name, p_locality_place_id, p_admin2_name,
    p_street_address, p_postal_code, p_address_source, p_address_original, p_address_source_url,
    p_address_review_reason, p_region_id);
end;
$$;
revoke all on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) to authenticated;

create function public.create_candidate_with_profile(
  p_wedding uuid,
  p_kind text,
  p_category text,
  p_name text,
  p_source_url text default null,
  p_source_checked_on date default null,
  p_location text default null,
  p_pricing_display text default null,
  p_price_minor bigint default null,
  p_price_basis text default null,
  p_notes text default null,
  p_seated_capacity integer default null,
  p_ceremony_capacity integer default null,
  p_idempotency_key text default null,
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
  p_region_id uuid default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_version integer;
begin
  v_id := public.create_candidate(p_wedding, p_kind, p_category, p_name, p_source_url,
    p_source_checked_on, p_location, p_pricing_display, p_price_minor, p_price_basis, p_notes,
    p_seated_capacity, p_ceremony_capacity, p_idempotency_key);
  select version into v_version from public.candidates where id = v_id;
  if v_version = 1 then
    perform public.update_candidate_profile(p_wedding, v_id, 1, p_general_email, p_contact_name,
      p_contact_email, p_max_guests, p_availability, p_availability_note, p_country_code,
      p_subdivision_code, p_locality_name, p_locality_place_id, p_admin2_name, p_street_address,
      p_postal_code, p_address_source, p_address_original, p_address_source_url,
      p_address_review_reason, p_region_id);
  end if;
  return v_id;
end;
$$;
revoke all on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid) to authenticated;
