-- Document bytes are staged privately before this call. Quote creation and links commit together.
create function public.create_proposal_with_documents(
  p_wedding uuid, p_candidate uuid, p_title text, p_documents uuid[],
  p_received_on date default null, p_valid_until date default null,
  p_source_url text default null, p_notes text default null, p_idempotency_key text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_proposal uuid;
  v_document uuid;
  v_user uuid := (select auth.uid());
  v_operation text := 'create_proposal_with_documents:' || p_wedding::text;
begin
  if p_documents is null or cardinality(p_documents) not between 1 and 5
      or array_position(p_documents, null) is not null then
    raise exception 'invalid quote files' using errcode = '22023';
  end if;
  perform app_private.lock_wedding_for_vendors(p_wedding);
  perform app_private.lock_wedding_for_budget(p_wedding);
  if p_idempotency_key is not null then
    v_proposal := app_private.idem_claim(v_user, v_operation, p_idempotency_key,
      md5(jsonb_build_array(p_candidate, p_title, p_documents, p_received_on,
        p_valid_until, p_source_url, p_notes)::text));
    if v_proposal is not null then return v_proposal; end if;
  end if;
  v_proposal := public.create_proposal(
    p_wedding, p_candidate, p_title, p_received_on, p_valid_until, p_source_url, p_notes, p_idempotency_key
  );
  foreach v_document in array p_documents loop
    perform public.link_document(p_wedding, v_document, 'proposal', v_proposal);
  end loop;
  if p_idempotency_key is not null then
    perform app_private.idem_done(v_user, v_operation, p_idempotency_key, v_proposal);
  end if;
  return v_proposal;
end;
$$;
revoke all on function public.create_proposal_with_documents(uuid, uuid, text, uuid[], date, date, text, text, text) from public, anon;
grant execute on function public.create_proposal_with_documents(uuid, uuid, text, uuid[], date, date, text, text, text) to authenticated;
