-- Task links (ADR-040): a to-do can be about one thing in the workspace, a venue or vendor
-- (candidate), an event or a hotel, so "everything to do with this venue" is one filter.
--
-- Rules:
--  * At most one link per task. Each link is a workspace-scoped foreign key, so a task can never
--    point at another wedding's record. If the record is ever hard-deleted, only the link column is
--    cleared (the task stays).
--  * Linking needs plan.edit (as every task write does). Venue, vendor and event names are readable
--    by every member (events through list_event_labels). Hotels are readable only by guest
--    managers, so linking one also needs the guests area; otherwise the RPC answers as if the hotel
--    did not exist.
--  * A new link must point at an active record (not archived). Keeping an existing link is always
--    allowed, so a task about a venue that was later archived can still be edited.
--  * Tasks stay readable by every member. A member who cannot read the linked record sees that a
--    task has a link, never its name (the name is read through the member's own RLS).
--  * create_task / update_task gain trailing p_link_kind / p_link_id; update stays a full
--    replacement, like notes and assignee. The idempotency hash includes the link.

alter table public.tasks
  add column candidate_id uuid,
  add column event_id uuid,
  add column hotel_id uuid,
  add constraint tasks_candidate_fk foreign key (wedding_id, candidate_id)
    references public.candidates (wedding_id, id) on delete set null (candidate_id),
  add constraint tasks_event_fk foreign key (wedding_id, event_id)
    references public.events (wedding_id, id) on delete set null (event_id),
  add constraint tasks_hotel_fk foreign key (wedding_id, hotel_id)
    references public.lodging_hotels (wedding_id, id) on delete set null (hotel_id),
  add constraint tasks_one_link check (num_nonnulls(candidate_id, event_id, hotel_id) <= 1);

create index tasks_candidate_idx on public.tasks (wedding_id, candidate_id)
  where candidate_id is not null and archived_at is null;
create index tasks_event_idx on public.tasks (wedding_id, event_id)
  where event_id is not null and archived_at is null;
create index tasks_hotel_idx on public.tasks (wedding_id, hotel_id)
  where hotel_id is not null and archived_at is null;

-- Validates a requested link and returns it as the three columns. p_current_* is the task's link
-- before this write (null on create): keeping it is always allowed. Unknown, archived, other-wedding
-- and not-visible records all give the same error, so existence is never revealed.
create function app_private.resolve_task_link(
  p_wedding uuid,
  p_kind text,
  p_id uuid,
  p_current_kind text default null,
  p_current_id uuid default null,
  out candidate_id uuid,
  out event_id uuid,
  out hotel_id uuid
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if p_kind is null and p_id is null then
    return;
  end if;
  if p_kind is null or p_id is null or p_kind not in ('candidate', 'event', 'hotel') then
    raise exception 'invalid link' using errcode = '22023';
  end if;
  if p_kind is distinct from p_current_kind or p_id is distinct from p_current_id then
    v_ok := case p_kind
      when 'candidate' then exists (
        select 1 from public.candidates c
        where c.id = p_id and c.wedding_id = p_wedding and c.archived_at is null)
      when 'event' then exists (
        select 1 from public.events e where e.id = p_id and e.wedding_id = p_wedding)
      when 'hotel' then app_private.can_manage_guests(p_wedding) and exists (
        select 1 from public.lodging_hotels h
        where h.id = p_id and h.wedding_id = p_wedding and h.archived_at is null)
    end;
    if not v_ok then
      raise exception 'invalid link' using errcode = '22023';
    end if;
  end if;
  candidate_id := case when p_kind = 'candidate' then p_id end;
  event_id := case when p_kind = 'event' then p_id end;
  hotel_id := case when p_kind = 'hotel' then p_id end;
end;
$$;
revoke all on function app_private.resolve_task_link(uuid, text, uuid, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------- create
drop function public.create_task(uuid, text, text, date, uuid, text);
create function public.create_task(
  p_wedding uuid,
  p_title text,
  p_notes text default null,
  p_due_date date default null,
  p_assignee uuid default null,
  p_idempotency_key text default null,
  p_link_kind text default null,
  p_link_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_link record;
  v_hash text;
  v_existing public.idempotency_keys%rowtype;
  v_task uuid;
begin
  v_wedding := app_private.lock_wedding_for_plan(p_wedding);
  if char_length(v_title) not between 1 and 160 then
    raise exception 'invalid title' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'notes are too long' using errcode = '22023';
  end if;
  if p_due_date is not null and p_due_date not between date '1970-01-01' and date '2200-12-31' then
    raise exception 'invalid date' using errcode = '22023';
  end if;
  perform app_private.assert_assignable(p_wedding, p_assignee);

  if p_idempotency_key is not null then
    v_hash := md5(concat_ws('|', v_title, coalesce(v_notes, ''), coalesce(p_due_date::text, ''),
                            coalesce(p_assignee::text, ''), coalesce(p_link_kind, ''),
                            coalesce(p_link_id::text, '')));
    insert into public.idempotency_keys (actor_scope, operation, key, request_hash)
      values (v_user::text, 'create_task:' || p_wedding::text, p_idempotency_key, v_hash)
      on conflict do nothing;
    select * into v_existing from public.idempotency_keys
      where actor_scope = v_user::text and operation = 'create_task:' || p_wedding::text
        and key = p_idempotency_key
      for update;
    if v_existing.request_hash <> v_hash then
      raise exception 'idempotency key reused with different request' using errcode = '23505';
    end if;
    if v_existing.response_ref is not null then
      return v_existing.response_ref;
    end if;
  end if;

  -- After the replay check: a replay returns the first task even if its record was archived since.
  select * into v_link from app_private.resolve_task_link(p_wedding, p_link_kind, p_link_id);

  insert into public.tasks (wedding_id, title, notes, due_date, date_kind, assignee_user_id,
                            candidate_id, event_id, hotel_id, created_by)
    values (p_wedding, v_title, v_notes, p_due_date, 'fixed', p_assignee,
            v_link.candidate_id, v_link.event_id, v_link.hotel_id, v_user)
    returning id into v_task;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'task', v_task, 'task.created',
            case when p_link_kind is null then '{}'::jsonb
                 else jsonb_build_object('link', p_link_kind) end,
            v_wedding.revision);

  if p_idempotency_key is not null then
    update public.idempotency_keys set response_ref = v_task
      where actor_scope = v_user::text and operation = 'create_task:' || p_wedding::text
        and key = p_idempotency_key;
  end if;
  return v_task;
end;
$$;

-- ---------------------------------------------------------------- update
drop function public.update_task(uuid, uuid, integer, text, text, date, uuid);
create function public.update_task(
  p_wedding uuid,
  p_task uuid,
  p_expected_version integer,
  p_title text,
  p_notes text default null,
  p_due_date date default null,
  p_assignee uuid default null,
  p_link_kind text default null,
  p_link_id uuid default null
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_old public.tasks%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_old_kind text;
  v_old_id uuid;
  v_link record;
  v_changed text[] := '{}';
  v_kind text;
  v_version integer;
begin
  v_wedding := app_private.lock_wedding_for_plan(p_wedding);
  select * into v_old from public.tasks where id = p_task and wedding_id = p_wedding for update;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if v_old.archived_at is not null or v_old.version <> p_expected_version then
    raise exception 'task changed, reload' using errcode = '55000';
  end if;
  if char_length(v_title) not between 1 and 160 then
    raise exception 'invalid title' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'notes are too long' using errcode = '22023';
  end if;
  if p_due_date is not null and p_due_date not between date '1970-01-01' and date '2200-12-31' then
    raise exception 'invalid date' using errcode = '22023';
  end if;
  perform app_private.assert_assignable(p_wedding, p_assignee);

  v_old_kind := case when v_old.candidate_id is not null then 'candidate'
                     when v_old.event_id is not null then 'event'
                     when v_old.hotel_id is not null then 'hotel' end;
  v_old_id := coalesce(v_old.candidate_id, v_old.event_id, v_old.hotel_id);
  select * into v_link
    from app_private.resolve_task_link(p_wedding, p_link_kind, p_link_id, v_old_kind, v_old_id);

  if v_title is distinct from v_old.title then v_changed := array_append(v_changed, 'title'); end if;
  if v_notes is distinct from v_old.notes then v_changed := array_append(v_changed, 'notes'); end if;
  if p_due_date is distinct from v_old.due_date then v_changed := array_append(v_changed, 'dueDate'); end if;
  if p_assignee is distinct from v_old.assignee_user_id then v_changed := array_append(v_changed, 'assignee'); end if;
  if p_link_kind is distinct from v_old_kind or p_link_id is distinct from v_old_id then
    v_changed := array_append(v_changed, 'link');
  end if;
  if coalesce(array_length(v_changed, 1), 0) = 0 then
    return v_old.version;
  end if;

  v_kind := case when 'dueDate' = any (v_changed) then 'fixed' else v_old.date_kind end;
  update public.tasks set title = v_title, notes = v_notes, due_date = p_due_date,
      assignee_user_id = p_assignee, date_kind = v_kind,
      candidate_id = v_link.candidate_id, event_id = v_link.event_id, hotel_id = v_link.hotel_id,
      version = version + 1
    where id = p_task
    returning version into v_version;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'task', p_task, 'task.updated',
            jsonb_build_object('changed', to_jsonb(v_changed)), v_wedding.revision);
  return v_version;
end;
$$;

revoke all on function public.create_task(uuid, text, text, date, uuid, text, text, uuid) from public, anon;
revoke all on function public.update_task(uuid, uuid, integer, text, text, date, uuid, text, uuid) from public, anon;
grant execute on function public.create_task(uuid, text, text, date, uuid, text, text, uuid) to authenticated;
grant execute on function public.update_task(uuid, uuid, integer, text, text, date, uuid, text, uuid) to authenticated;
