-- A workspace-private planning draft. The event, discovery and ledger tables remain authoritative
-- for event logistics, quote terms and signed commitments respectively.
alter table public.proposals add constraint proposals_builder_source_key
  unique (wedding_id, candidate_id, id);

create table public.wedding_builder_slots (
  id uuid primary key,
  wedding_id uuid not null,
  event_id uuid not null,
  template_key text,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  candidate_id uuid,
  proposal_id uuid,
  manual_label text check (manual_label is null or char_length(btrim(manual_label)) between 1 and 160),
  estimate_minor bigint check (estimate_minor between 0 and 100000000999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  position integer not null check (position >= 1),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (wedding_id, event_id, template_key),
  check (proposal_id is null or candidate_id is not null),
  check (manual_label is null or candidate_id is null),
  foreign key (wedding_id, event_id) references public.events (wedding_id, id) on delete cascade,
  foreign key (wedding_id, candidate_id) references public.candidates (wedding_id, id),
  foreign key (wedding_id, candidate_id, proposal_id)
    references public.proposals (wedding_id, candidate_id, id)
);
create index wedding_builder_slots_event_idx on public.wedding_builder_slots (wedding_id, event_id, position)
  where archived_at is null;
create trigger wedding_builder_slots_touch before update on public.wedding_builder_slots
  for each row execute function app_private.touch_updated_at();

alter table public.wedding_builder_slots enable row level security;
revoke all on public.wedding_builder_slots from public, anon, authenticated;
grant select on public.wedding_builder_slots to authenticated;
create policy wedding_builder_slots_read on public.wedding_builder_slots for select to authenticated
  using (app_private.can_manage_budget(wedding_id));

create function app_private.lock_wedding_for_builder(p_wedding uuid)
returns public.weddings
language plpgsql security definer
set search_path = ''
as $$
begin
  if not app_private.can_manage_budget(p_wedding) then
    raise exception using errcode = '42501', message = 'Budget access is required';
  end if;
  return app_private.lock_wedding_for_plan(p_wedding);
end;
$$;
revoke all on function app_private.lock_wedding_for_builder(uuid) from public, anon, authenticated;

create function public.save_wedding_builder_slot(
  p_wedding uuid, p_event uuid, p_slot uuid, p_expected_version integer, p_title text,
  p_candidate uuid, p_proposal uuid, p_manual_label text, p_estimate_minor bigint, p_currency text
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
  v_slot public.wedding_builder_slots;
  v_proposal public.proposals;
  v_currency text;
  v_title text := btrim(p_title);
  v_manual text := nullif(btrim(p_manual_label), '');
  v_position integer;
begin
  v_wedding := app_private.lock_wedding_for_builder(p_wedding);
  if not exists (select 1 from public.events where wedding_id = p_wedding and id = p_event) then
    raise exception using errcode = '22023', message = 'Event is no longer available';
  end if;
  select * into v_slot from public.wedding_builder_slots
    where wedding_id = p_wedding and event_id = p_event and id = p_slot and archived_at is null;
  if p_expected_version = 0 and v_slot.id is not null then
    if v_slot.version = 1 and (v_slot.title, v_slot.candidate_id, v_slot.proposal_id, v_slot.manual_label,
        v_slot.estimate_minor, v_slot.currency) is not distinct from
        (v_title, p_candidate, p_proposal, v_manual, p_estimate_minor, p_currency) then
      return;
    end if;
    raise exception using errcode = 'WB409', message = 'Slot changed';
  elsif coalesce(v_slot.version, 0) is distinct from p_expected_version or
      (p_expected_version = 0 and exists (select 1 from public.wedding_builder_slots where id = p_slot)) then
    raise exception using errcode = 'WB409', message = 'Slot changed';
  end if;

  if p_candidate is not null and p_candidate is distinct from v_slot.candidate_id and not exists (
    select 1 from public.candidates where wedding_id = p_wedding and id = p_candidate
      and archived_at is null and stage not in ('declined', 'cancelled')
  ) then
    raise exception using errcode = '22023', message = 'Venue or vendor is no longer available';
  end if;

  v_currency := v_wedding.base_currency;
  if p_proposal is not null then
    select * into v_proposal from public.proposals
      where wedding_id = p_wedding and candidate_id = p_candidate and id = p_proposal;
    if v_proposal.id is null or (p_proposal is distinct from v_slot.proposal_id
        and (v_proposal.archived_at is not null or v_proposal.status <> 'open')) then
      raise exception using errcode = '22023', message = 'Quote is no longer available for that provider';
    end if;
    v_currency := v_proposal.currency;
  elsif v_slot.id is not null and v_slot.proposal_id is null and
      p_candidate is not distinct from v_slot.candidate_id then
    v_currency := v_slot.currency;
  end if;
  if p_currency is distinct from v_currency then
    raise exception using errcode = 'WB409', message = 'Currency changed';
  end if;

  if v_slot.id is null then
    select coalesce(max(position), 0) + 1 into v_position from public.wedding_builder_slots
      where wedding_id = p_wedding and event_id = p_event and archived_at is null;
    if (select count(*) from public.wedding_builder_slots
        where wedding_id = p_wedding and event_id = p_event and archived_at is null) >= 80 then
      raise exception using errcode = 'WB422', message = 'Event has too many needs';
    end if;
    insert into public.wedding_builder_slots
      (id, wedding_id, event_id, title, candidate_id, proposal_id, manual_label, estimate_minor, currency, position)
      values (p_slot, p_wedding, p_event, v_title, p_candidate, p_proposal, v_manual,
              p_estimate_minor, v_currency, v_position);
  else
    update public.wedding_builder_slots set title = v_title, candidate_id = p_candidate,
      proposal_id = p_proposal, manual_label = v_manual, estimate_minor = p_estimate_minor,
      currency = v_currency, version = version + 1
      where id = v_slot.id;
  end if;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, auth.uid(), 'event', p_event, 'builder.slot_saved', '{}'::jsonb, v_wedding.revision);
end;
$$;

create function public.archive_wedding_builder_slot(
  p_wedding uuid, p_event uuid, p_slot uuid, p_expected_version integer
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
begin
  v_wedding := app_private.lock_wedding_for_builder(p_wedding);
  update public.wedding_builder_slots set archived_at = now(), version = version + 1
    where wedding_id = p_wedding and event_id = p_event and id = p_slot
      and archived_at is null and version = p_expected_version;
  if not found then
    raise exception using errcode = 'WB409', message = 'Slot changed';
  end if;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, auth.uid(), 'event', p_event, 'builder.slot_archived', '{}'::jsonb, v_wedding.revision);
end;
$$;

create function public.add_wedding_builder_template(p_wedding uuid, p_event uuid, p_template text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
  v_labels text[];
  v_position integer;
  v_added integer;
begin
  v_wedding := app_private.lock_wedding_for_builder(p_wedding);
  if not exists (select 1 from public.events where wedding_id = p_wedding and id = p_event) then
    raise exception using errcode = '22023', message = 'Event is no longer available';
  end if;
  v_labels := case p_template
    when 'ceremony' then array['Ceremony space', 'Officiant', 'Florals', 'Ceremony music', 'Photography',
                             'Videography', 'Chairs and rentals', 'Restrooms', 'Weather backup']
    when 'reception' then array['Reception space', 'Food and beverage', 'Tables', 'Linens', 'Chairs',
                               'Florals', 'Photography', 'Videography', 'Music and sound', 'Cake and dessert',
                               'Restrooms', 'Setup and cleanup']
    when 'rehearsal' then array['Rehearsal space', 'Food and beverage', 'Tables and seating',
                               'Transportation', 'Setup and cleanup']
    when 'welcome' then array['Welcome party space', 'Food and beverage', 'Music and sound',
                              'Tables and seating', 'Transportation', 'Setup and cleanup']
    when 'brunch' then array['Brunch space', 'Food and beverage', 'Tables and seating',
                             'Photography', 'Setup and cleanup']
    when 'other' then array['Event space', 'Food and beverage', 'Equipment and rentals', 'Setup and cleanup']
  end;
  if v_labels is null then
    raise exception using errcode = '22023', message = 'Unknown starter template';
  end if;

  select coalesce(max(position), 0) into v_position from public.wedding_builder_slots
    where wedding_id = p_wedding and event_id = p_event and archived_at is null;
  insert into public.wedding_builder_slots
    (id, wedding_id, event_id, template_key, title, currency, position)
    select gen_random_uuid(), p_wedding, p_event, pg_catalog.md5(lower(label)), label,
      v_wedding.base_currency, (v_position + n)::integer
    from unnest(v_labels) with ordinality as t(label, n)
    on conflict (wedding_id, event_id, template_key) do nothing;
  get diagnostics v_added = row_count;

  if (select count(*) from public.wedding_builder_slots
      where wedding_id = p_wedding and event_id = p_event and archived_at is null) > 80 then
    raise exception using errcode = 'WB422', message = 'Event has too many needs';
  end if;
  if v_added > 0 then
    insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
      values (p_wedding, auth.uid(), 'event', p_event, 'builder.template_added',
        jsonb_build_object('count', v_added), v_wedding.revision);
  end if;
  return v_added;
end;
$$;

create function public.split_wedding_builder_cost(
  p_wedding uuid, p_candidate uuid, p_proposal uuid, p_currency text, p_changes jsonb
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
  v_count integer;
  v_updated integer;
begin
  v_wedding := app_private.lock_wedding_for_builder(p_wedding);
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Invalid split';
  end if;
  v_count := jsonb_array_length(p_changes);
  if p_candidate is null or p_currency is null or v_count not between 2 and 1000 then
    raise exception using errcode = '22023', message = 'Invalid split';
  end if;
  -- A group spans every event sharing this provider, quote and currency. Changes to membership
  -- and stale row versions both invalidate an old split, with no partial write.
  if v_count <> (select count(*) from public.wedding_builder_slots
      where wedding_id = p_wedding and candidate_id = p_candidate and
        proposal_id is not distinct from p_proposal and currency = p_currency and archived_at is null) then
    raise exception using errcode = 'WB409', message = 'Split changed';
  end if;
  update public.wedding_builder_slots s set estimate_minor = c.amount, version = s.version + 1
    from jsonb_to_recordset(p_changes) as c(id uuid, version integer, amount bigint)
    where s.wedding_id = p_wedding and s.candidate_id = p_candidate and
      s.proposal_id is not distinct from p_proposal and s.currency = p_currency and
      s.archived_at is null and s.id = c.id and s.version = c.version;
  get diagnostics v_updated = row_count;
  if v_updated <> v_count then
    raise exception using errcode = 'WB409', message = 'Split changed';
  end if;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, auth.uid(), 'candidate', p_candidate, 'builder.cost_split',
      jsonb_build_object('count', v_count), v_wedding.revision);
end;
$$;

revoke all on function public.save_wedding_builder_slot(uuid, uuid, uuid, integer, text, uuid, uuid, text, bigint, text),
  public.archive_wedding_builder_slot(uuid, uuid, uuid, integer),
  public.add_wedding_builder_template(uuid, uuid, text),
  public.split_wedding_builder_cost(uuid, uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.save_wedding_builder_slot(uuid, uuid, uuid, integer, text, uuid, uuid, text, bigint, text),
  public.archive_wedding_builder_slot(uuid, uuid, uuid, integer),
  public.add_wedding_builder_template(uuid, uuid, text),
  public.split_wedding_builder_cost(uuid, uuid, uuid, text, jsonb) to authenticated;
