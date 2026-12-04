-- Light or dark guest pages (ADR-041).
-- * weddings gains guest_theme: the look of the public website and RSVP links. Light by default;
--   the couple may choose dark, or let each guest's device decide.
-- * The weddings touch trigger (version + updated_at) now skips an update that changes only
--   guest_theme. Every other update fires it exactly as before.
-- * set_guest_theme changes it. Same permission as publishing the website (owners and partners),
--   since it changes what the public sees. It is presentation only: it takes effect at once,
--   without republishing, and does not bump the wedding's version, so an open Wedding Details form
--   is not made stale by it. A same-value call is a no-op with no audit row.
-- * public_site_view and public_site_invite_view add "theme" to what visitors receive.
-- * public_guest_theme returns it for RSVP pages, service role only, by a wedding id the server
--   has already taken from a validated invitation.

alter table public.weddings
  add column guest_theme text not null default 'light'
    check (guest_theme in ('light', 'dark', 'system'));

drop trigger weddings_touch on public.weddings;
create trigger weddings_touch before update on public.weddings
  for each row
  when (old.guest_theme is not distinct from new.guest_theme
        or (to_jsonb(old) - 'guest_theme') is distinct from (to_jsonb(new) - 'guest_theme'))
  execute function app_private.touch_updated_at();

create function public.set_guest_theme(p_wedding uuid, p_theme text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_old public.weddings%rowtype;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  -- Lock, then authorize. Non-members and unknown ids get the same error.
  select * into v_old from public.weddings where id = p_wedding for update;
  if not found or not app_private.can_publish_site(p_wedding) then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  if p_theme is null or p_theme not in ('light', 'dark', 'system') then
    raise exception 'unknown theme' using errcode = '22023';
  end if;
  if v_old.guest_theme = p_theme then
    return p_theme;
  end if;

  update public.weddings set guest_theme = p_theme where id = p_wedding;

  insert into public.audit_events (wedding_id, actor_id, entity_type, entity_id, action, safe_changes, revision)
    values (p_wedding, v_user, 'wedding', p_wedding, 'wedding.guest_theme_changed',
            jsonb_build_object('from', v_old.guest_theme, 'to', p_theme), v_old.revision);
  return p_theme;
end;
$$;
revoke all on function public.set_guest_theme(uuid, text) from public, anon;
grant execute on function public.set_guest_theme(uuid, text) to authenticated;

-- Same as R1-14, plus the wedding's guest theme.
create or replace function public.public_site_view(p_slug text) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select app_private.site_public_view(s.published, null)
         || jsonb_build_object('theme', w.guest_theme)
    from public.wedding_sites s
    join public.weddings w on w.id = s.wedding_id
   where s.slug = lower(coalesce(p_slug, '')) and s.published is not null;
$$;

create or replace function public.public_site_invite_view(p_slug text, p_token_hash text, p_client text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site public.wedding_sites%rowtype;
  v_inv public.invitations%rowtype;
begin
  perform app_private.rsvp_throttle(p_client, false);
  select * into v_site from public.wedding_sites
    where slug = lower(coalesce(p_slug, '')) and published is not null;
  if found then
    select * into v_inv from public.invitations
      where token_hash = p_token_hash and wedding_id = v_site.wedding_id
        and revoked_at is null and expires_at > now();
  end if;
  if v_inv.id is null then
    perform app_private.rsvp_throttle(p_client, true);
    return null;
  end if;
  return app_private.site_public_view(v_site.published, v_inv.event_id)
         || jsonb_build_object('invitation', jsonb_build_object('label', v_inv.label))
         || jsonb_build_object('theme',
              (select w.guest_theme from public.weddings w where w.id = v_site.wedding_id));
end;
$$;

revoke all on function public.public_site_view(text) from public, anon, authenticated;
revoke all on function public.public_site_invite_view(text, text, text) from public, anon, authenticated;
grant execute on function public.public_site_view(text) to service_role;
grant execute on function public.public_site_invite_view(text, text, text) to service_role;

create function public.public_guest_theme(p_wedding uuid) returns text
language sql stable
security definer
set search_path = ''
as $$
  select coalesce((select w.guest_theme from public.weddings w where w.id = p_wedding), 'light');
$$;
revoke all on function public.public_guest_theme(uuid) from public, anon, authenticated;
grant execute on function public.public_guest_theme(uuid) to service_role;
