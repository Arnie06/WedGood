-- Serialize builder writes, including template insertion and whole-bundle saves. The plan helper
-- takes a shared lock, which on its own permits competing writes to the same event or bundle.
create or replace function app_private.lock_wedding_for_builder(p_wedding uuid)
returns public.weddings
language plpgsql security definer
set search_path = ''
as $$
declare
  v_wedding public.weddings;
begin
  if not app_private.can_edit_plan(p_wedding) or not app_private.can_manage_budget(p_wedding) then
    raise exception using errcode = '42501', message = 'Plan and budget access are required';
  end if;
  select * into v_wedding from public.weddings where id = p_wedding for update;
  if not found or not app_private.can_edit_plan(p_wedding) or not app_private.can_manage_budget(p_wedding) then
    raise exception using errcode = '42501', message = 'Plan and budget access are required';
  end if;
  return v_wedding;
end;
$$;
