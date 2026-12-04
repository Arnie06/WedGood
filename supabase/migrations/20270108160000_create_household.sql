-- A household can be prepared separately from adding its guests.
create function public.create_household(
  p_wedding uuid, p_name text, p_address text, p_notes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_wedding public.weddings%rowtype;
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  v_wedding := app_private.lock_wedding_for_guests(p_wedding);
  if char_length(v_name) not between 1 and 120
     or char_length(coalesce(v_address, '')) > 300
     or char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'invalid household' using errcode = '22023';
  end if;
  insert into public.households (wedding_id, name, address, notes)
    values (p_wedding, v_name, v_address, v_notes) returning id into v_id;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, (select auth.uid()), 'household', v_id, 'household.created', '{}'::jsonb, v_wedding.revision);
  return v_id;
end;
$$;
revoke all on function public.create_household(uuid, text, text, text) from public, anon;
grant execute on function public.create_household(uuid, text, text, text) to authenticated;
