-- Venue profile and scorecard (ADR-036).
-- Contacts live on candidates (venues and vendors both have them). Max guests,
-- availability, region and the six 1-5 ratings are venue-only. Scoring weights are
-- per wedding and always total 100. Ratings are the couple's own judgement: null
-- means "not rated yet", never zero.

alter table public.candidates
  add column general_email text check (
    general_email is null or (char_length(general_email) <= 254
      and general_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  add column contact_name text check (
    contact_name is null or char_length(contact_name) between 1 and 120),
  add column contact_email text check (
    contact_email is null or (char_length(contact_email) <= 254
      and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));

alter table public.venues
  add column max_guests integer check (max_guests is null or max_guests between 1 and 100000),
  add column availability text check (
    availability is null or availability in ('available', 'limited', 'unavailable')),
  add column availability_note text check (
    availability_note is null or char_length(availability_note) between 1 and 300),
  -- U.S. Census Bureau regions and divisions are derived from the state in the app.
  add column region_state text check (region_state is null or region_state in (
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS',
    'KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC',
    'ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY')),
  add column region_county text check (
    region_county is null or char_length(region_county) between 1 and 100),
  add column region_source text check (
    region_source is null or region_source in ('census_geocoder', 'location_text', 'manual')),
  add constraint venues_region_complete check (
    (region_state is null) = (region_source is null)
    and (region_county is null or region_source = 'census_geocoder')),
  add column score_vibe smallint check (score_vibe between 1 and 5),
  add column score_cost_value smallint check (score_cost_value between 1 and 5),
  add column score_guest_experience smallint check (score_guest_experience between 1 and 5),
  add column score_layout smallint check (score_layout between 1 and 5),
  add column score_flexibility smallint check (score_flexibility between 1 and 5),
  add column score_service smallint check (score_service between 1 and 5);

alter table public.weddings
  add column venue_weight_vibe smallint not null default 25 check (venue_weight_vibe between 0 and 100),
  add column venue_weight_cost_value smallint not null default 25
    check (venue_weight_cost_value between 0 and 100),
  add column venue_weight_guest_experience smallint not null default 15
    check (venue_weight_guest_experience between 0 and 100),
  add column venue_weight_layout smallint not null default 15
    check (venue_weight_layout between 0 and 100),
  add column venue_weight_flexibility smallint not null default 10
    check (venue_weight_flexibility between 0 and 100),
  add column venue_weight_service smallint not null default 10
    check (venue_weight_service between 0 and 100),
  add constraint weddings_venue_weights_total check (
    venue_weight_vibe + venue_weight_cost_value + venue_weight_guest_experience
    + venue_weight_layout + venue_weight_flexibility + venue_weight_service = 100);

-- ---------------------------------------------------------------- profile
-- Full replacement of the profile fields, guarded by the caller's version. Venue-only
-- fields must be null for vendors. Audit records which groups changed, not the values.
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
  p_region_state text default null,
  p_region_county text default null,
  p_region_source text default null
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
  v_county text := nullif(btrim(coalesce(p_region_county, '')), '');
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
     or v_note is not null or p_region_state is not null or v_county is not null
     or p_region_source is not null) then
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
    if p_region_state is distinct from v_venue.region_state or v_county is distinct from v_venue.region_county
       or p_region_source is distinct from v_venue.region_source
      then v_changed := array_append(v_changed, 'region'); end if;
  end if;
  if coalesce(array_length(v_changed, 1), 0) = 0 then
    return v_old.version;
  end if;

  -- Column checks validate the values; a bad value raises 23514 and nothing is written.
  update public.candidates set general_email = v_general, contact_name = v_name,
      contact_email = v_contact, version = version + 1
    where id = p_candidate returning version into v_version;
  if v_old.kind = 'venue' then
    update public.venues set max_guests = p_max_guests, availability = p_availability,
        availability_note = v_note, region_state = p_region_state, region_county = v_county,
        region_source = p_region_source
      where candidate_id = p_candidate;
  end if;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'candidate', p_candidate, 'candidate.profile_updated',
            jsonb_build_object('changed', to_jsonb(v_changed)), v_wedding.revision);
  return v_version;
end;
$$;
revoke all on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text) from public, anon;
grant execute on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text) to authenticated;

-- One transaction for the details form: the existing field update, then the profile.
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
  p_region_state text default null,
  p_region_county text default null,
  p_region_source text default null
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
    p_region_state, p_region_county, p_region_source);
end;
$$;
revoke all on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text) from public, anon;
grant execute on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text) to authenticated;

-- Create plus profile in one transaction. An idempotent retry returns the first id and
-- leaves the profile alone once anything has changed the record since.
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
  p_region_state text default null,
  p_region_county text default null,
  p_region_source text default null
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
      p_contact_email, p_max_guests, p_availability, p_availability_note, p_region_state,
      p_region_county, p_region_source);
  end if;
  return v_id;
end;
$$;
revoke all on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text) from public, anon;
grant execute on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- scores
-- Replaces all six ratings at once. Null clears a rating ("not rated yet").
create function public.set_venue_scores(
  p_wedding uuid,
  p_candidate uuid,
  p_expected_version integer,
  p_vibe integer default null,
  p_cost_value integer default null,
  p_guest_experience integer default null,
  p_layout integer default null,
  p_flexibility integer default null,
  p_service integer default null
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.candidates%rowtype;
  v_venue public.venues%rowtype;
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.candidates where id = p_candidate and wedding_id = p_wedding for update;
  if not found or v_old.kind <> 'venue' then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.archived_at is not null or v_old.version <> p_expected_version then
    raise exception 'candidate changed, reload' using errcode = '55000';
  end if;
  if exists (
    select 1 from unnest(array[p_vibe, p_cost_value, p_guest_experience, p_layout, p_flexibility, p_service]) s
    where s is not null and s not between 1 and 5
  ) then
    raise exception 'invalid score' using errcode = '22023';
  end if;
  select * into v_venue from public.venues where candidate_id = p_candidate;
  if p_vibe is not distinct from v_venue.score_vibe
     and p_cost_value is not distinct from v_venue.score_cost_value
     and p_guest_experience is not distinct from v_venue.score_guest_experience
     and p_layout is not distinct from v_venue.score_layout
     and p_flexibility is not distinct from v_venue.score_flexibility
     and p_service is not distinct from v_venue.score_service then
    return v_old.version;
  end if;
  update public.venues set score_vibe = p_vibe, score_cost_value = p_cost_value,
      score_guest_experience = p_guest_experience, score_layout = p_layout,
      score_flexibility = p_flexibility, score_service = p_service
    where candidate_id = p_candidate;
  update public.candidates set version = version + 1 where id = p_candidate
    returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_user, 'candidate', p_candidate, 'venue.scores_updated', v_wedding.revision);
  return v_version;
end;
$$;
revoke all on function public.set_venue_scores(uuid, uuid, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.set_venue_scores(uuid, uuid, integer, integer, integer, integer, integer, integer, integer) to authenticated;

-- ---------------------------------------------------------------- weights
create function public.update_venue_score_weights(
  p_wedding uuid,
  p_expected_version integer,
  p_vibe integer,
  p_cost_value integer,
  p_guest_experience integer,
  p_layout integer,
  p_flexibility integer,
  p_service integer
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_old public.weddings%rowtype;
  v_version integer;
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
  if exists (
    select 1 from unnest(array[p_vibe, p_cost_value, p_guest_experience, p_layout, p_flexibility, p_service]) w
    where w is null or w not between 0 and 100
  ) or p_vibe + p_cost_value + p_guest_experience + p_layout + p_flexibility + p_service <> 100 then
    raise exception 'weights must total 100' using errcode = '22023';
  end if;
  if p_vibe = v_old.venue_weight_vibe and p_cost_value = v_old.venue_weight_cost_value
     and p_guest_experience = v_old.venue_weight_guest_experience
     and p_layout = v_old.venue_weight_layout and p_flexibility = v_old.venue_weight_flexibility
     and p_service = v_old.venue_weight_service then
    return v_old.version;
  end if;
  update public.weddings set venue_weight_vibe = p_vibe, venue_weight_cost_value = p_cost_value,
      venue_weight_guest_experience = p_guest_experience, venue_weight_layout = p_layout,
      venue_weight_flexibility = p_flexibility, venue_weight_service = p_service,
      version = version + 1, revision = revision + 1
    where id = p_wedding returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'wedding', p_wedding, 'wedding.venue_weights_updated', v_old.revision + 1);
  return v_version;
end;
$$;
revoke all on function public.update_venue_score_weights(uuid, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.update_venue_score_weights(uuid, integer, integer, integer, integer, integer, integer, integer) to authenticated;
