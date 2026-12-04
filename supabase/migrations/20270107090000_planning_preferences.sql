-- Shared planning criteria. Keep existing JSON keys owned by other settings.
create function public.update_planning_preferences(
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
        key not in ('dates', 'regions', 'style', 'requirements', 'guestNeeds', 'priorities')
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
revoke all on function public.update_planning_preferences(uuid, integer, jsonb) from public, anon;
grant execute on function public.update_planning_preferences(uuid, integer, jsonb) to authenticated;
