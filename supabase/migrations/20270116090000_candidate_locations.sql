-- Where venues and vendors are, and how people browse to them (ADR-043).
--
-- * Location: country (ISO 3166-1 alpha-2), first-level subdivision (ISO 3166-2, optional:
--   not every country has one we keep), locality with an optional directory place ID
--   (U.S. Census place GEOID or GeoNames ID), county/district, street, postal code.
--   The original address text and the page it came from are kept beside the fields.
-- * Destination region: an app-managed browsing category with its own ID and aliases,
--   separate from the location. Optional for every record. A destination can reach into
--   several subdivisions (Lake Tahoe spans California and Nevada).
-- * Venues' U.S.-only region columns (ADR-036) move into the location fields and are
--   dropped. The Census region/division label is still derived in code from the state.
-- * Existing records keep their location text unchanged. Clear matches are backfilled;
--   anything uncertain is flagged for review, never guessed.

-- ---------------------------------------------------------------- catalog
create table public.destination_regions (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 80),
  name text not null check (char_length(name) between 1 and 120 and name = btrim(name)),
  aliases text[] not null default '{}',
  source text not null check (source in ('tourism_board', 'curated')),
  active boolean not null default true,
  sort_order integer not null default 0
);

-- Each row says one area belongs to a destination: a whole subdivision, a county in it, a
-- locality in it (by place key), or an exact directory place.
create table public.destination_region_places (
  id bigint generated always as identity primary key,
  destination_id text not null references public.destination_regions (id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  subdivision_code text check (subdivision_code ~ '^[A-Z]{2}-[A-Z0-9]{1,3}$'
    and left(subdivision_code, 2) = country_code),
  locality_key text check (locality_key ~ '^[a-z0-9]+( [a-z0-9]+)*$'),
  admin2_key text check (admin2_key ~ '^[a-z0-9]+( [a-z0-9]+)*$'),
  place_id text check (place_id ~ '^(uscensus|geonames):[0-9]{1,12}$'),
  check (num_nonnulls(locality_key, admin2_key, place_id) <= 1),
  check ((locality_key is null and admin2_key is null) or subdivision_code is not null)
);
create index destination_region_places_lookup
  on public.destination_region_places (country_code, subdivision_code);

-- The catalog is app content, the same for everyone: readable when signed in, changed only
-- by migrations.
alter table public.destination_regions enable row level security;
alter table public.destination_region_places enable row level security;
revoke all on public.destination_regions, public.destination_region_places from anon, authenticated;
grant select on public.destination_regions, public.destination_region_places to authenticated;
create policy destination_regions_read on public.destination_regions
  for select to authenticated using (true);
create policy destination_region_places_read on public.destination_region_places
  for select to authenticated using (true);

-- Visit California's 12 tourism regions, as a starting point. Only the three named after a
-- county are matched automatically (by that county); the rest are chosen by hand until
-- their areas are curated.
insert into public.destination_regions (id, name, aliases, source, sort_order) values
  ('us-ca-san-diego-county', 'San Diego County', '{"San Diego"}', 'tourism_board', 100),
  ('us-ca-orange-county', 'Orange County', '{"OC"}', 'tourism_board', 101),
  ('us-ca-deserts', 'Deserts', '{"California Deserts","Palm Springs area"}', 'tourism_board', 102),
  ('us-ca-inland-empire', 'Inland Empire', '{}', 'tourism_board', 103),
  ('us-ca-los-angeles-county', 'Los Angeles County', '{"Los Angeles","LA"}', 'tourism_board', 104),
  ('us-ca-central-coast', 'Central Coast', '{}', 'tourism_board', 105),
  ('us-ca-central-valley', 'Central Valley', '{}', 'tourism_board', 106),
  ('us-ca-gold-country', 'Gold Country', '{}', 'tourism_board', 107),
  ('us-ca-san-francisco-bay-area', 'San Francisco Bay Area', '{"Bay Area"}', 'tourism_board', 108),
  ('us-ca-high-sierra', 'High Sierra', '{}', 'tourism_board', 109),
  ('us-ca-shasta-cascade', 'Shasta Cascade', '{"Shasta-Cascade"}', 'tourism_board', 110),
  ('us-ca-north-coast', 'North Coast', '{}', 'tourism_board', 111),
-- Curated, more local destinations.
  ('us-ca-napa-valley', 'Napa Valley', '{"Napa","Napa wine country"}', 'curated', 10),
  ('us-ca-sonoma-county', 'Sonoma County', '{"Sonoma","Sonoma wine country"}', 'curated', 11),
  ('us-ca-monterey-carmel-big-sur', 'Monterey / Carmel / Big Sur',
    '{"Monterey","Carmel","Big Sur","Monterey Peninsula"}', 'curated', 12),
  ('us-ca-santa-barbara', 'Santa Barbara and Santa Ynez Valley',
    '{"Santa Barbara","Santa Ynez Valley"}', 'curated', 13),
  ('us-lake-tahoe', 'Lake Tahoe', '{"Tahoe"}', 'curated', 14),
  ('us-ny-hudson-valley', 'Hudson Valley', '{"Hudson River Valley"}', 'curated', 20),
  ('it-tuscany', 'Tuscany', '{"Toscana"}', 'curated', 30),
  ('it-amalfi-coast', 'Amalfi Coast', '{"Costiera Amalfitana"}', 'curated', 31);

insert into public.destination_region_places (destination_id, country_code, subdivision_code, admin2_key)
values
  ('us-ca-san-diego-county', 'US', 'US-CA', 'san diego county'),
  ('us-ca-orange-county', 'US', 'US-CA', 'orange county'),
  ('us-ca-los-angeles-county', 'US', 'US-CA', 'los angeles county');

insert into public.destination_region_places (destination_id, country_code, subdivision_code, locality_key)
select d, c, s, l from (values
  ('us-ca-napa-valley', 'US', 'US-CA', array['napa', 'yountville', 'st helena', 'saint helena',
    'calistoga', 'rutherford', 'oakville', 'american canyon']),
  ('us-ca-sonoma-county', 'US', 'US-CA', array['sonoma', 'healdsburg', 'santa rosa', 'petaluma',
    'glen ellen', 'kenwood', 'sebastopol', 'geyserville', 'windsor', 'bodega bay', 'guerneville']),
  ('us-ca-monterey-carmel-big-sur', 'US', 'US-CA', array['monterey', 'carmel', 'carmel by the sea',
    'carmel valley', 'pacific grove', 'pebble beach', 'big sur']),
  ('us-ca-santa-barbara', 'US', 'US-CA', array['santa barbara', 'montecito', 'santa ynez', 'solvang',
    'los olivos', 'buellton', 'carpinteria']),
  ('us-lake-tahoe', 'US', 'US-CA', array['south lake tahoe', 'tahoe city', 'truckee', 'olympic valley',
    'kings beach', 'homewood', 'tahoma']),
  ('us-lake-tahoe', 'US', 'US-NV', array['stateline', 'incline village', 'zephyr cove', 'glenbrook',
    'crystal bay']),
  ('us-ny-hudson-valley', 'US', 'US-NY', array['hudson', 'rhinebeck', 'beacon', 'kingston',
    'new paltz', 'cold spring', 'tarrytown', 'saugerties']),
  ('it-amalfi-coast', 'IT', 'IT-72', array['amalfi', 'positano', 'ravello', 'praiano', 'maiori',
    'minori', 'atrani', 'conca dei marini', 'furore', 'cetara', 'vietri sul mare', 'scala', 'tramonti'])
) as t(d, c, s, ls), unnest(ls) as l;

-- Tuscany is the whole region.
insert into public.destination_region_places (destination_id, country_code, subdivision_code)
values ('it-tuscany', 'IT', 'IT-52');

-- ---------------------------------------------------------------- location fields
alter table public.candidates
  add column country_code text check (country_code ~ '^[A-Z]{2}$'),
  add column subdivision_code text check (subdivision_code ~ '^[A-Z]{2}-[A-Z0-9]{1,3}$'),
  add column locality_name text check (char_length(locality_name) between 1 and 120),
  add column locality_place_id text check (locality_place_id ~ '^(uscensus|geonames):[0-9]{1,12}$'),
  add column admin2_name text check (char_length(admin2_name) between 1 and 100),
  add column street_address text check (char_length(street_address) between 1 and 200),
  add column postal_code text check (char_length(postal_code) between 1 and 20),
  add column address_source text check (
    address_source in ('manual', 'website', 'geocoder', 'location_text')),
  add column address_original text check (char_length(address_original) between 1 and 300),
  add column address_source_url text check (
    char_length(address_source_url) <= 2000 and address_source_url ~ '^https?://'),
  add column address_review_reason text check (
    address_review_reason in ('incomplete', 'ambiguous', 'not_found', 'conflict')),
  add column destination_region_id text references public.destination_regions (id),
  add column destination_source text check (destination_source in ('suggested', 'manual')),
  add constraint candidates_subdivision_in_country check (
    subdivision_code is null or (country_code is not null and left(subdivision_code, 2) = country_code)),
  add constraint candidates_place_id_needs_locality check (
    locality_place_id is null or locality_name is not null),
  -- A suggestion always names a destination; "manual" with no destination means the
  -- member chose "No destination", which re-saves and re-imports keep.
  add constraint candidates_destination_source check (
    (destination_region_id is null or destination_source is not null)
    and (destination_source is distinct from 'suggested' or destination_region_id is not null));
create index candidates_destination_idx on public.candidates (wedding_id, destination_region_id);
create index candidates_place_idx on public.candidates (wedding_id, country_code, subdivision_code);

-- ---------------------------------------------------------------- helpers
-- Same rule as placeKey() in src/domain/places/keys.ts (catalog keys are plain ASCII).
create function app_private.place_key(p_text text) returns text
language sql immutable set search_path = ''
as $$ select nullif(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^[:alnum:]]+', ' ', 'g')), '') $$;
revoke all on function app_private.place_key(text) from public, anon, authenticated;

-- The one destination a place clearly belongs to, or null. The most specific kind of match
-- wins: exact place ID, then locality in its subdivision, then county, then a whole
-- subdivision. Two destinations tied at the best level is not a clear match: null.
create function public.suggest_destination_region(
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
    where a.country_code = p_country
  ), best as (
    select min(rank) as r from ranked
  )
  select case when count(distinct ranked.destination_id) = 1 then min(ranked.destination_id) end
  from ranked join best on ranked.rank = best.r
$$;
revoke all on function public.suggest_destination_region(text, text, text, text, text) from public, anon;
grant execute on function public.suggest_destination_region(text, text, text, text, text) to authenticated;

-- Reads an existing record's location the way ADR-036 did, taking only clear matches: a
-- U.S. state code (upper case) or name as the last part, the part before it as the
-- locality, anything earlier as the street. Used once by the backfill below; kept so the
-- rule can be tested.
create function app_private.place_from_legacy(
  p_location text,
  p_region_state text,
  p_region_county text,
  p_region_source text
) returns table (
  country_code text, subdivision_code text, locality_name text, admin2_name text,
  street_address text, postal_code text, address_source text, address_review_reason text
)
language plpgsql immutable set search_path = ''
as $$
declare
  v_states text[][] := array[
    ['AL','alabama'],['AK','alaska'],['AZ','arizona'],['AR','arkansas'],['CA','california'],
    ['CO','colorado'],['CT','connecticut'],['DE','delaware'],['DC','district of columbia'],
    ['FL','florida'],['GA','georgia'],['HI','hawaii'],['ID','idaho'],['IL','illinois'],
    ['IN','indiana'],['IA','iowa'],['KS','kansas'],['KY','kentucky'],['LA','louisiana'],
    ['ME','maine'],['MD','maryland'],['MA','massachusetts'],['MI','michigan'],['MN','minnesota'],
    ['MS','mississippi'],['MO','missouri'],['MT','montana'],['NE','nebraska'],['NV','nevada'],
    ['NH','new hampshire'],['NJ','new jersey'],['NM','new mexico'],['NY','new york'],
    ['NC','north carolina'],['ND','north dakota'],['OH','ohio'],['OK','oklahoma'],['OR','oregon'],
    ['PA','pennsylvania'],['RI','rhode island'],['SC','south carolina'],['SD','south dakota'],
    ['TN','tennessee'],['TX','texas'],['UT','utah'],['VT','vermont'],['VA','virginia'],
    ['WA','washington'],['WV','west virginia'],['WI','wisconsin'],['WY','wyoming']];
  v_parts text[];
  v_n integer;
  v_last text;
  v_zip text;
  v_text_state text;
  v_locality text;
  v_street text;
  i integer;
begin
  v_parts := array(select btrim(regexp_replace(x, '\s+', ' ', 'g'))
                     from unnest(string_to_array(coalesce(p_location, ''), ',')) x
                    where btrim(x) <> '');
  v_n := coalesce(array_length(v_parts, 1), 0);
  if v_n > 1 and v_parts[v_n] ~* '^(usa|u\.s\.a\.?|us|u\.s\.?|united states( of america)?)$' then
    v_n := v_n - 1;
  end if;
  if v_n > 1 and v_parts[v_n] ~ '^\d{5}(-\d{4})?$' then
    v_zip := v_parts[v_n];
    v_n := v_n - 1;
  end if;
  if v_n >= 1 then
    v_last := v_parts[v_n];
    v_zip := coalesce(v_zip, substring(v_last from '\s(\d{5}(?:-\d{4})?)$'));
    v_last := btrim(regexp_replace(v_last, '\s+\d{5}(-\d{4})?$', ''));
    for i in 1 .. array_length(v_states, 1) loop
      if v_last = v_states[i][1] or lower(v_last) = v_states[i][2] then
        v_text_state := v_states[i][1];
      end if;
    end loop;
    if v_text_state is not null and v_n >= 2 and v_parts[v_n - 1] !~ '\d' then
      v_locality := left(v_parts[v_n - 1], 120);
      if v_n >= 3 then v_street := left(array_to_string(v_parts[1 : v_n - 2], ', '), 200); end if;
    end if;
  end if;

  if p_region_state is not null then
    country_code := 'US';
    subdivision_code := 'US-' || p_region_state;
    admin2_name := nullif(btrim(coalesce(p_region_county, '')), '');
    address_source := case p_region_source when 'manual' then 'manual'
                        when 'census_geocoder' then 'geocoder' else 'location_text' end;
    if v_text_state is not null and v_text_state <> p_region_state then
      -- A state chosen by hand that the text disagrees with: keep the choice, ask.
      address_review_reason := 'conflict';
    else
      locality_name := v_locality;
      street_address := v_street;
      postal_code := case when v_locality is not null then v_zip end;
      address_review_reason := case when v_locality is null then 'incomplete' end;
    end if;
  elsif v_text_state is not null then
    country_code := 'US';
    subdivision_code := 'US-' || v_text_state;
    locality_name := v_locality;
    street_address := v_street;
    postal_code := case when v_locality is not null then v_zip end;
    address_source := 'location_text';
    address_review_reason := case when v_locality is null then 'incomplete' end;
  elsif nullif(btrim(coalesce(p_location, '')), '') is not null then
    address_review_reason := 'not_found';
  end if;
  return next;
end;
$$;
revoke all on function app_private.place_from_legacy(text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- backfill
update public.candidates c
   set country_code = p.country_code,
       subdivision_code = p.subdivision_code,
       locality_name = p.locality_name,
       admin2_name = p.admin2_name,
       street_address = p.street_address,
       postal_code = p.postal_code,
       address_source = p.address_source,
       address_review_reason = p.address_review_reason,
       address_original = left(nullif(btrim(coalesce(c.location, '')), ''), 300)
  from public.candidates c2
  left join public.venues v on v.candidate_id = c2.id
  cross join lateral app_private.place_from_legacy(c2.location, v.region_state, v.region_county,
                                                   v.region_source) p
 where c2.id = c.id
   and (c.location is not null or v.region_state is not null);

update public.candidates c
   set destination_region_id = s.id, destination_source = 'suggested'
  from (select id as cid, public.suggest_destination_region(country_code, subdivision_code,
                 locality_name, null, admin2_name) as id
          from public.candidates where country_code is not null) s
 where s.cid = c.id and s.id is not null;

-- The U.S.-only columns are now in the location fields.
alter table public.venues
  drop column region_state,
  drop column region_county,
  drop column region_source;

-- ---------------------------------------------------------------- profile writes
drop function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text);
drop function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text);
drop function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text);

-- Full replacement of the profile fields, guarded by the caller's version. Venue-only
-- fields must be null for vendors; location and destination apply to both. Audit records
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
  -- A destination must be in the catalog and active, unless it is the one already saved.
  if v_dest is not null and v_dest is distinct from v_old.destination_region_id
     and not exists (select 1 from public.destination_regions where id = v_dest and active) then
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

  -- Column checks validate the values; a bad value raises 23514 and nothing is written.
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
revoke all on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_candidate_profile(uuid, uuid, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated;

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
    p_address_review_reason, p_destination_region_id, p_destination_source);
end;
$$;
revoke all on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_candidate_details(uuid, uuid, integer, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated;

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
      p_address_review_reason, p_destination_region_id, p_destination_source);
  end if;
  return v_id;
end;
$$;
revoke all on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_candidate_with_profile(uuid, text, text, text, text, date, text, text, bigint, text, text, integer, integer, text, text, text, text, integer, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) to authenticated;
