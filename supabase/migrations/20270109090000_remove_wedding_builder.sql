-- The wedding day builder is removed. Event logistics, discovery records and the booking ledger
-- were never changed by it, so only the builder's own draft table, functions and the unique key it
-- added to proposals are dropped.
drop function if exists public.assign_wedding_builder_bundle(uuid, uuid, uuid, jsonb, uuid);
drop function if exists public.save_wedding_builder_slot(uuid, uuid, uuid, integer, text, uuid, uuid, text, bigint, text);
drop function if exists public.archive_wedding_builder_slot(uuid, uuid, uuid, integer);
drop function if exists public.add_wedding_builder_template(uuid, uuid, text);
drop function if exists public.split_wedding_builder_cost(uuid, uuid, uuid, text, jsonb);
drop function if exists app_private.lock_wedding_for_builder(uuid);
drop table if exists public.wedding_builder_slots;
alter table public.proposals drop constraint if exists proposals_builder_source_key;
