alter table public.rides add column if not exists rider_live_lat double precision, add column if not exists rider_live_lng double precision, add column if not exists rider_live_at timestamptz;
create or replace function public.rider_update_live_location(p_ride_id uuid, p_lat double precision, p_lng double precision) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'bad coordinates'; end if;
  update public.rides set rider_live_lat=p_lat, rider_live_lng=p_lng, rider_live_at=now()
   where id=p_ride_id and rider_id=auth.uid() and status in ('requested','accepted','arrived');
end $$;
revoke all on function public.rider_update_live_location(uuid,double precision,double precision) from public, anon;
grant execute on function public.rider_update_live_location(uuid,double precision,double precision) to authenticated;
