-- Each returned invitation must correspond to the token at the same position in the batch.
create or replace function public.create_invitations(
  p_wedding uuid,
  p_event_id uuid,
  p_groups jsonb,
  p_plus_one_quota integer,
  p_expires_at timestamptz,
  p_token_hashes text[],
  p_idempotency_key text,
  p_deadline timestamptz default null
) returns table (o_invitation_id uuid, o_label text, o_replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_prior uuid;
  v_batch uuid := gen_random_uuid();
  v_n integer;
  v_group jsonb;
  v_idx integer;
  v_ids uuid[];
  v_hid uuid;
  v_label text;
  v_inv uuid;
  v_created uuid[] := '{}';
  v_gid text;
begin
  v_wedding := app_private.lock_wedding_for_guests(p_wedding);
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 128
     or p_groups is null or jsonb_typeof(p_groups) <> 'array'
     or jsonb_array_length(p_groups) not between 1 and 200
     or p_plus_one_quota is null or p_plus_one_quota not between 0 and 5
     or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '2 years'
     or (p_deadline is not null and (p_deadline <= now() or p_deadline > p_expires_at))
     or p_token_hashes is null
     or coalesce(cardinality(p_token_hashes), 0) <> jsonb_array_length(p_groups)
     or exists (select 1 from unnest(p_token_hashes) t where t is null or t !~ '^[0-9a-f]{64}$')
     or (select count(distinct t) from unnest(p_token_hashes) t) <> cardinality(p_token_hashes) then
    raise exception 'invalid invitations' using errcode = '22023';
  end if;
  if not exists (select 1 from public.events where id = p_event_id and wedding_id = p_wedding) then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  v_prior := app_private.idem_claim(v_user, 'create_invitations:' || p_wedding::text, p_idempotency_key,
    md5(p_event_id::text || '|' || p_groups::text || '|' || p_plus_one_quota || '|' ||
        coalesce(p_deadline::text, '') || '|' || p_expires_at::text));
  if v_prior is not null then
    return query select i.id, i.label, true from public.invitations i
      where i.batch_id = v_prior and i.wedding_id = p_wedding order by i.created_at, i.id;
    return;
  end if;

  v_n := jsonb_array_length(p_groups);
  for v_idx in 1..v_n loop
    v_group := p_groups -> (v_idx - 1);
    if jsonb_typeof(v_group) <> 'object' or jsonb_typeof(v_group -> 'guestIds') <> 'array'
       or jsonb_array_length(v_group -> 'guestIds') not between 1 and 12
       or coalesce(jsonb_typeof(v_group -> 'householdId'), 'null') not in ('null', 'string') then
      raise exception 'invalid invitations' using errcode = '22023';
    end if;
    v_ids := '{}';
    for v_gid in select jsonb_array_elements_text(v_group -> 'guestIds') loop
      if not app_private.is_uuid(v_gid) then
        raise exception 'invalid invitations' using errcode = '22023';
      end if;
      v_ids := v_ids || v_gid::uuid;
    end loop;
    if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids)
       or (select count(*) from public.guests
            where id = any (v_ids) and wedding_id = p_wedding and archived_at is null) <> cardinality(v_ids) then
      raise exception 'invalid invitations' using errcode = '22023';
    end if;
    v_hid := null;
    v_label := null;
    if jsonb_typeof(v_group -> 'householdId') = 'string' then
      if not app_private.is_uuid(v_group ->> 'householdId') then
        raise exception 'invalid invitations' using errcode = '22023';
      end if;
      v_hid := (v_group ->> 'householdId')::uuid;
      select h.name into v_label from public.households h
        where h.id = v_hid and h.wedding_id = p_wedding and h.archived_at is null;
      if v_label is null then
        raise exception 'invalid invitations' using errcode = '22023';
      end if;
    end if;
    if v_label is null then
      select g.full_name into v_label from public.guests g
        where g.id = any (v_ids) order by g.full_name, g.id limit 1;
    end if;
    insert into public.invitations (wedding_id, event_id, household_id, batch_id, label, token_hash,
        plus_one_quota, deadline, expires_at, created_by)
      values (p_wedding, p_event_id, v_hid, v_batch, v_label, p_token_hashes[v_idx],
              p_plus_one_quota, p_deadline, p_expires_at, v_user)
      returning id into v_inv;
    v_created := array_append(v_created, v_inv);
    insert into public.invitation_members (wedding_id, invitation_id, event_id, guest_id)
      select p_wedding, v_inv, p_event_id, x from unnest(v_ids) x;
  end loop;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'invitation_batch', v_batch, 'invitation.created',
            jsonb_build_object('invitations', v_n), v_wedding.revision);
  perform app_private.idem_done(v_user, 'create_invitations:' || p_wedding::text, p_idempotency_key, v_batch);
  return query select i.id, i.label, false
    from unnest(v_created) with ordinality as created(id, position)
    join public.invitations i on i.id = created.id
    order by created.position;
end;
$$;
