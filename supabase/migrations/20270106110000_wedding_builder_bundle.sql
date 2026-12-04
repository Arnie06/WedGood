-- Assign one saved source to several event needs in one transaction.
create function public.assign_wedding_builder_bundle(
  p_wedding uuid, p_event uuid, p_candidate uuid, p_changes jsonb, p_proposal uuid default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
  v_currency text;
  v_change record;
  v_slot public.wedding_builder_slots;
begin
  v_wedding := app_private.lock_wedding_for_builder(p_wedding);
  if p_candidate is null or jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Invalid bundle';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 80 then
    raise exception using errcode = '22023', message = 'Invalid bundle';
  end if;
  if not exists (
    select 1 from public.candidates where wedding_id = p_wedding and id = p_candidate
      and archived_at is null and stage not in ('declined', 'cancelled')
  ) then
    raise exception using errcode = '22023', message = 'Venue or vendor is no longer available';
  end if;
  v_currency := v_wedding.base_currency;
  if p_proposal is not null then
    select currency into v_currency from public.proposals
      where wedding_id = p_wedding and candidate_id = p_candidate and id = p_proposal
        and archived_at is null and status = 'open';
    if not found then
      raise exception using errcode = '22023', message = 'Quote is no longer available for that provider';
    end if;
  end if;

  for v_change in select * from jsonb_to_recordset(p_changes) as c(id uuid, version integer) loop
    select * into v_slot from public.wedding_builder_slots
      where wedding_id = p_wedding and event_id = p_event and id = v_change.id
        and version = v_change.version and archived_at is null;
    if not found then
      raise exception using errcode = 'WB409', message = 'Slot changed';
    end if;
    if v_slot.candidate_id = p_candidate and v_slot.proposal_id is not distinct from p_proposal then
      continue;
    end if;
    perform public.save_wedding_builder_slot(
      p_wedding, p_event, v_slot.id, v_slot.version, v_slot.title, p_candidate, p_proposal, null,
      case when v_slot.currency = v_currency then v_slot.estimate_minor else null end, v_currency
    );
  end loop;
end;
$$;

revoke all on function public.assign_wedding_builder_bundle(uuid, uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function public.assign_wedding_builder_bundle(uuid, uuid, uuid, jsonb, uuid) to authenticated;
