-- Destinations chosen by hand still need a "where" for browsing (ADR-043). An area row can
-- now describe where a destination is without being used to suggest it, so a tourism
-- region like Gold Country sits under California in the filters but is never suggested
-- for every California venue.

alter table public.destination_region_places
  add column suggests boolean not null default true;

insert into public.destination_region_places (destination_id, country_code, subdivision_code, suggests)
select id, 'US', 'US-CA', false
  from public.destination_regions r
 where r.id like 'us-ca-%'
   and not exists (select 1 from public.destination_region_places p where p.destination_id = r.id);

create or replace function public.suggest_destination_region(
  p_country text,
  p_subdivision text default null,
  p_locality text default null,
  p_place_id text default null,
  p_admin2 text default null
) returns text
language sql stable security definer set search_path = ''
as $$
  with ranked as (
    select a.destination_id,
      case
        when p_place_id is not null and a.place_id = p_place_id then 1
        when a.locality_key is not null and a.locality_key = app_private.place_key(p_locality)
             and a.subdivision_code = p_subdivision then 2
        when a.admin2_key is not null and a.admin2_key = app_private.place_key(p_admin2)
             and a.subdivision_code = p_subdivision then 3
        when a.locality_key is null and a.admin2_key is null and a.place_id is null
             and a.subdivision_code = p_subdivision then 4
      end as rank
    from public.destination_region_places a
    join public.destination_regions d on d.id = a.destination_id and d.active
    where a.country_code = p_country and a.suggests
  ), best as (
    select min(rank) as r from ranked
  )
  select case when count(distinct ranked.destination_id) = 1 then min(ranked.destination_id) end
  from ranked join best on ranked.rank = best.r
$$;
