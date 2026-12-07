-- live rider location lives in its own table: readable only by the rider and the ASSIGNED captain
create table if not exists public.ride_live_locations (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  lat double precision not null, lng double precision not null, updated_at timestamptz not null default now()
);
alter table public.ride_live_locations enable row level security;
revoke all on public.ride_live_locations from anon, authenticated;
grant select on public.ride_live_locations to authenticated;
drop policy if exists "assigned captain reads rider live" on public.ride_live_locations;
create policy "assigned captain reads rider live" on public.ride_live_locations for select to authenticated
  using (exists (select 1 from public.rides r where r.id=ride_id and r.driver_id is not null and r.driver_id=public.current_driver_id()));
drop policy if exists "rider reads own live" on public.ride_live_locations;
create policy "rider reads own live" on public.ride_live_locations for select to authenticated
  using (exists (select 1 from public.rides r where r.id=ride_id and r.rider_id=auth.uid()));
update public.rides set rider_live_lat=null, rider_live_lng=null, rider_live_at=null where rider_live_at is not null;
create or replace function public.rider_update_live_location(p_ride_id uuid, p_lat double precision, p_lng double precision) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'bad coordinates'; end if;
  if exists (select 1 from public.rides where id=p_ride_id and rider_id=auth.uid() and status in ('requested','accepted','arrived')) then
    insert into public.ride_live_locations(ride_id,lat,lng,updated_at) values (p_ride_id,p_lat,p_lng,now())
    on conflict (ride_id) do update set lat=excluded.lat, lng=excluded.lng, updated_at=now();
  end if;
end $$;
