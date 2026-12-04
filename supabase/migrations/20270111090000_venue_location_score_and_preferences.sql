-- ADR-036 follow-up: a seventh venue rating, Location; weights edited with the planning
-- preferences in one save; the "style" and "requirements" planning preferences removed.

-- ---------------------------------------------------------------- location rating
alter table public.venues
  add column score_location smallint check (score_location between 1 and 5);

alter table public.weddings drop constraint weddings_venue_weights_total;
alter table public.weddings
  add column venue_weight_location smallint not null default 0
    check (venue_weight_location between 0 and 100);

-- Weddings still on the original suggested split move to the new one. A split the couple
-- chose is kept as it was, with Location at 0 so their total stays 100.
update public.weddings set venue_weight_vibe = 20, venue_weight_cost_value = 20,
    venue_weight_location = 15, venue_weight_guest_experience = 10, venue_weight_layout = 15,
    venue_weight_flexibility = 10, venue_weight_service = 10
  where venue_weight_vibe = 25 and venue_weight_cost_value = 25
    and venue_weight_guest_experience = 15 and venue_weight_layout = 15
    and venue_weight_flexibility = 10 and venue_weight_service = 10;

alter table public.weddings
  alter column venue_weight_vibe set default 20,
  alter column venue_weight_cost_value set default 20,
  alter column venue_weight_location set default 15,
  alter column venue_weight_guest_experience set default 10,
  add constraint weddings_venue_weights_total check (
    venue_weight_vibe + venue_weight_cost_value + venue_weight_location
    + venue_weight_guest_experience + venue_weight_layout + venue_weight_flexibility
    + venue_weight_service = 100);

drop function public.set_venue_scores(uuid, uuid, integer, integer, integer, integer, integer, integer, integer);
create function public.set_venue_scores(
  p_wedding uuid,
  p_candidate uuid,
  p_expected_version integer,
  p_vibe integer default null,
  p_cost_value integer default null,
  p_location integer default null,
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
    select 1 from unnest(array[p_vibe, p_cost_value, p_location, p_guest_experience, p_layout,
                               p_flexibility, p_service]) s
    where s is not null and s not between 1 and 5
  ) then
    raise exception 'invalid score' using errcode = '22023';
  end if;
  select * into v_venue from public.venues where candidate_id = p_candidate;
  if p_vibe is not distinct from v_venue.score_vibe
     and p_cost_value is not distinct from v_venue.score_cost_value
     and p_location is not distinct from v_venue.score_location
     and p_guest_experience is not distinct from v_venue.score_guest_experience
     and p_layout is not distinct from v_venue.score_layout
     and p_flexibility is not distinct from v_venue.score_flexibility
     and p_service is not distinct from v_venue.score_service then
    return v_old.version;
  end if;
  update public.venues set score_vibe = p_vibe, score_cost_value = p_cost_value,
      score_location = p_location, score_guest_experience = p_guest_experience,
      score_layout = p_layout, score_flexibility = p_flexibility, score_service = p_service
    where candidate_id = p_candidate;
  update public.candidates set version = version + 1 where id = p_candidate
    returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_user, 'candidate', p_candidate, 'venue.scores_updated', v_wedding.revision);
  return v_version;
end;
$$;
revoke all on function public.set_venue_scores(uuid, uuid, integer, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.set_venue_scores(uuid, uuid, integer, integer, integer, integer, integer, integer, integer, integer) to authenticated;

drop function public.update_venue_score_weights(uuid, integer, integer, integer, integer, integer, integer, integer);
create function public.update_venue_score_weights(
  p_wedding uuid,
  p_expected_version integer,
  p_vibe integer,
  p_cost_value integer,
  p_location integer,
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
    select 1 from unnest(array[p_vibe, p_cost_value, p_location, p_guest_experience, p_layout,
                               p_flexibility, p_service]) w
    where w is null or w not between 0 and 100
  ) or p_vibe + p_cost_value + p_location + p_guest_experience + p_layout + p_flexibility
       + p_service <> 100 then
    raise exception 'weights must total 100' using errcode = '22023';
  end if;
  if p_vibe = v_old.venue_weight_vibe and p_cost_value = v_old.venue_weight_cost_value
     and p_location = v_old.venue_weight_location
     and p_guest_experience = v_old.venue_weight_guest_experience
     and p_layout = v_old.venue_weight_layout and p_flexibility = v_old.venue_weight_flexibility
     and p_service = v_old.venue_weight_service then
    return v_old.version;
  end if;
  update public.weddings set venue_weight_vibe = p_vibe, venue_weight_cost_value = p_cost_value,
      venue_weight_location = p_location, venue_weight_guest_experience = p_guest_experience,
      venue_weight_layout = p_layout, venue_weight_flexibility = p_flexibility,
      venue_weight_service = p_service, version = version + 1, revision = revision + 1
    where id = p_wedding returning version into v_version;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'wedding', p_wedding, 'wedding.venue_weights_updated', v_old.revision + 1);
  return v_version;
end;
$$;
revoke all on function public.update_venue_score_weights(uuid, integer, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.update_venue_score_weights(uuid, integer, integer, integer, integer, integer, integer, integer, integer) to authenticated;

-- ---------------------------------------------------------------- planning preferences
-- Drop the two removed free-text preferences from saved data; an emptied object goes too.
update public.weddings
  set preferences = case
    when (preferences -> 'planning') - 'style' - 'requirements' = '{}'::jsonb
      then preferences - 'planning'
    else jsonb_set(preferences, '{planning}', (preferences -> 'planning') - 'style' - 'requirements')
  end
  where preferences -> 'planning' ?| array['style', 'requirements'];

create or replace function public.update_planning_preferences(
  p_wedding uuid, p_expected_version integer, p_preferences jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_next jsonb;
  v_version integer;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  select * into v_wedding from public.weddings where id = p_wedding for update;
  if not found or not app_private.has_role(
    p_wedding, array['owner', 'partner']::public.membership_role[]
  ) then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  if p_expected_version is distinct from v_wedding.version then
    raise exception 'wedding changed, reload' using errcode = '55000';
  end if;

  if jsonb_typeof(p_preferences) is distinct from 'object' then
    raise exception 'invalid planning preferences' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_each(p_preferences) as field(key, value)
    where (
      key = 'airportMinutes' and case when jsonb_typeof(value) = 'number' then
        value::numeric not between 1 and 720 or value::numeric <> trunc(value::numeric)
      else true end
    ) or (
      key <> 'airportMinutes' and (
        key not in ('dates', 'regions', 'guestNeeds', 'priorities')
        or jsonb_typeof(value) <> 'string' or char_length(value #>> '{}') > 600
        or value #>> '{}' !~ '[^[:space:]]'
      )
    )
  ) then
    raise exception 'invalid planning preferences' using errcode = '22023';
  end if;

  v_next := v_wedding.preferences - 'planning';
  if p_preferences <> '{}'::jsonb then
    v_next := v_next || jsonb_build_object('planning', p_preferences);
  end if;
  if v_next = v_wedding.preferences then
    return v_wedding.version;
  end if;

  update public.weddings set preferences = v_next, version = version + 1, revision = revision + 1
    where id = p_wedding returning version into v_version;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'wedding', p_wedding, 'wedding.planning_preferences_updated',
            v_wedding.revision + 1);
  return v_version;
end;
$$;

-- One save for the Planning preferences tray: preferences, then venue weights, atomically.
create function public.update_planning_preferences_and_weights(
  p_wedding uuid,
  p_expected_version integer,
  p_preferences jsonb,
  p_vibe integer,
  p_cost_value integer,
  p_location integer,
  p_guest_experience integer,
  p_layout integer,
  p_flexibility integer,
  p_service integer
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_version integer;
begin
  v_version := public.update_planning_preferences(p_wedding, p_expected_version, p_preferences);
  return public.update_venue_score_weights(p_wedding, v_version, p_vibe, p_cost_value, p_location,
    p_guest_experience, p_layout, p_flexibility, p_service);
end;
$$;
revoke all on function public.update_planning_preferences_and_weights(uuid, integer, jsonb, integer, integer, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.update_planning_preferences_and_weights(uuid, integer, jsonb, integer, integer, integer, integer, integer, integer, integer) to authenticated;
