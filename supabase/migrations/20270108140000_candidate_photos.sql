-- Keep existing private venue objects and support equivalent vendor photos.
alter table public.candidates drop constraint candidates_check3;
alter table public.candidates rename column venue_photo_key to photo_key;
alter table public.candidates rename constraint candidates_venue_photo_key_key to candidates_photo_key_key;

create function public.update_candidate_presentation(
  p_wedding uuid, p_candidate uuid, p_expected_version integer,
  p_category text default null, p_photo uuid default null,
  p_remove_photo boolean default false, p_update_category boolean default false,
  p_fill_empty boolean default false
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.candidates%rowtype;
  v_category text;
  v_photo text;
  v_new_key text;
begin
  v_wedding := app_private.lock_wedding_for_vendors(p_wedding);
  select * into v_old from public.candidates
    where wedding_id = p_wedding and id = p_candidate and archived_at is null
    for update;
  if not found or (p_update_category and v_old.kind <> 'venue') then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.version is distinct from p_expected_version
     or (p_fill_empty and v_old.photo_key is not null) then
    raise exception 'candidate changed, reload' using errcode = '55000';
  end if;
  if p_fill_empty and (p_photo is null or p_remove_photo or p_update_category) then
    raise exception 'invalid photo import' using errcode = '22023';
  end if;

  v_category := case when p_update_category then nullif(btrim(p_category), '') else v_old.venue_category end;
  -- Versioned keys prevent a retired object from being reattached during storage cleanup.
  v_new_key := p_wedding::text || '/' || v_old.kind || 's/' || p_candidate::text || '/'
               || p_expected_version::text || '/' || p_photo::text;
  if not app_private.valid_collection_category(v_category) or (
    p_photo is not null and (
      coalesce(p_remove_photo, false) or not exists (
        select 1 from storage.objects where bucket_id = 'wedding-design' and name = v_new_key
      )
    )
  ) then
    raise exception 'invalid photo or category' using errcode = '22023';
  end if;
  v_photo := case when p_remove_photo then null else coalesce(v_new_key, v_old.photo_key) end;
  if v_category is not distinct from v_old.venue_category and v_photo is not distinct from v_old.photo_key then
    return null;
  end if;
  update public.candidates set venue_category = v_category, photo_key = v_photo, version = version + 1
    where id = p_candidate;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'candidate', p_candidate, 'candidate.presentation_updated', v_wedding.revision);
  if v_photo is distinct from v_old.photo_key then
    return v_old.photo_key;
  end if;
  return null;
end;
$$;
revoke all on function public.update_candidate_presentation(uuid, uuid, integer, text, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_candidate_presentation(uuid, uuid, integer, text, uuid, boolean, boolean, boolean) to authenticated;

create or replace function public.update_venue_presentation(
  p_wedding uuid, p_candidate uuid, p_expected_version integer,
  p_category text default null, p_photo uuid default null, p_remove_photo boolean default false
) returns text
language sql security invoker set search_path = ''
as $$
  select public.update_candidate_presentation(
    p_wedding, p_candidate, p_expected_version, p_category, p_photo, p_remove_photo, true
  );
$$;
