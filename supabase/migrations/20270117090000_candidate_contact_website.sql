-- A vendor's or venue's own website, shown under Contact. It is separate from source_url,
-- the page a member reads details from (autofill), which may be a listing or a sub-page.
-- The venue category also moves into the one details save, so Edit details saves name,
-- category, contact and location in a single versioned transaction.
alter table public.candidates
  add column contact_website text check (
    contact_website is null or (
      char_length(contact_website) between 8 and 2000
      and contact_website ~* '^https?://[^[:space:]]+$'
    )
  );

drop function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid);
drop function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid);
drop function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid);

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
  p_region_id uuid default null,
  p_contact_website text default null,
  p_set_venue_category boolean default false,
  p_venue_category text default null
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
  v_website text := nullif(btrim(coalesce(p_contact_website, '')), '');
  v_category text;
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
  if p_set_venue_category and v_old.kind <> 'venue' and nullif(btrim(coalesce(p_venue_category, '')), '') is not null then
    raise exception 'venue fields apply to venues only' using errcode = '22023';
  end if;
  v_category := case when p_set_venue_category then nullif(btrim(coalesce(p_venue_category, '')), '')
                     else v_old.venue_category end;
  if not app_private.valid_collection_category(v_category) then
    raise exception 'invalid category' using errcode = '22023';
  end if;
  select * into v_venue from public.venues where candidate_id = p_candidate;

  if v_general is distinct from v_old.general_email then v_changed := array_append(v_changed, 'general_email'); end if;
  if v_name is distinct from v_old.contact_name or v_contact is distinct from v_old.contact_email
    then v_changed := array_append(v_changed, 'contact'); end if;
  if v_website is distinct from v_old.contact_website then v_changed := array_append(v_changed, 'contact_website'); end if;
  if v_category is distinct from v_old.venue_category then v_changed := array_append(v_changed, 'category'); end if;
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
      contact_website = v_website, venue_category = v_category,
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
revoke all on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) from public, anon;
grant execute on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) to authenticated;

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
  p_region_id uuid default null,
  p_contact_website text default null,
  p_set_venue_category boolean default false,
  p_venue_category text default null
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
    p_address_review_reason, p_region_id, p_contact_website, p_set_venue_category, p_venue_category);
end;
$$;
revoke all on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) from public, anon;
grant execute on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) to authenticated;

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
  p_region_id uuid default null,
  p_contact_website text default null,
  p_set_venue_category boolean default false,
  p_venue_category text default null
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
      p_address_review_reason, p_region_id, p_contact_website, p_set_venue_category, p_venue_category);
  end if;
  return v_id;
end;
$$;
revoke all on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) from public, anon;
grant execute on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, uuid, text, boolean, text) to authenticated;
