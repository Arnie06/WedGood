-- Keep active event links labelled with a remaining named guest or their household.
create or replace function public.remove_event_guest(
  p_wedding uuid, p_event uuid, p_member uuid, p_invitation_version integer
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_wedding public.weddings%rowtype;
  v_member public.invitation_members%rowtype;
  v_inv public.invitations%rowtype;
begin
  v_wedding := app_private.lock_wedding_for_guests(p_wedding);
  select * into v_member from public.invitation_members
    where wedding_id = p_wedding and event_id = p_event and id = p_member;
  if not found then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  select * into v_inv from public.invitations
    where wedding_id = p_wedding and event_id = p_event and id = v_member.invitation_id for update;
  if not v_member.active or v_inv.revoked_at is not null
     or v_inv.version is distinct from p_invitation_version then
    raise exception 'invitation changed, reload' using errcode = '55000';
  end if;

  -- Membership in a live multi-event link shares one audience across its events.
  if exists (
    select 1 from public.invitation_parties p where p.id = v_inv.party_id
      and p.wedding_id = p_wedding and p.revoked_at is null and p.expires_at > now()
  ) then
    raise exception 'revoke the shared link before editing its guest list' using errcode = '55006';
  end if;

  if not v_member.is_plus_one and not exists (
    select 1 from public.invitation_members m where m.invitation_id = v_inv.id
      and m.id <> p_member and m.active and not m.is_plus_one
  ) then
    -- Never leave an invitation with only guest-added plus-ones and no named invitee.
    perform public.revoke_invitation(p_wedding, v_inv.id, p_invitation_version);
    return;
  end if;

  perform app_private.seating_on_member_change(p_event, v_member.guest_id, null);
  update public.invitation_members set active = false, version = version + 1 where id = p_member;
  update public.invitations set
    label = case when v_inv.household_id is not null then v_inv.label else (
      select g.full_name from public.invitation_members m
      join public.guests g on g.id = m.guest_id and g.wedding_id = m.wedding_id
      where m.invitation_id = v_inv.id and m.active and not m.is_plus_one
      order by g.full_name, g.id limit 1
    ) end,
    plus_ones_used = greatest(0, plus_ones_used - (case when v_member.is_plus_one then 1 else 0 end)),
    version = version + 1 where id = v_inv.id;
  update public.weddings set revision = revision + 1 where id = p_wedding;
  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, revision)
    values (p_wedding, v_actor, 'invitation_member', p_member, 'invitation.member_removed',
            v_wedding.revision + 1);
end;
$$;
