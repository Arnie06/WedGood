-- Venue photo bytes are served by the app so its upload-preview setting cannot be bypassed.
drop policy wedding_design_select_venue_photo on storage.objects;

create or replace function public.update_venue_presentation(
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
    return v_old.venue_photo_key;
  end if;
  return null;
end;
$$;
