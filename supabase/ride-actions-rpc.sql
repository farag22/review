-- Riders and captains could edit any column of their ride (including the fare) through direct
-- table updates. All ride changes now go through functions that only touch the intended columns.
create or replace function public.captain_accept_ride(p_ride_id uuid)
returns rides language plpgsql security definer set search_path to 'public' as $function$
declare v_driver public.drivers; r public.rides;
begin
  select * into v_driver from public.drivers where id = public.current_driver_id();
  if v_driver.id is null then raise exception 'لا يوجد حساب كابتن'; end if;
  if coalesce(v_driver.locked, false) or coalesce(v_driver.debt, 0) >= 300 then raise exception 'حسابك مقفول بسبب المديونية'; end if;
  if not coalesce(v_driver.is_online, false) then raise exception 'اتصل أولاً لقبول الطلبات'; end if;
  if exists (select 1 from public.rides where driver_id = v_driver.id and status in ('accepted','arriving','arrived','in_progress')) then
    raise exception 'لديك رحلة جارية بالفعل';
  end if;
  update public.rides set driver_id = v_driver.id, status = 'accepted', accepted_at = now()
  where id = p_ride_id and status = 'requested' and driver_id is null
    and (v_driver.ride_type is null or ride_type = v_driver.ride_type)
  returning * into r;
  if r.id is null then raise exception 'تم قبول الطلب من كابتن آخر'; end if;
  return r;
end; $function$;

create or replace function public.rider_start_ride(p_ride_id uuid)
returns rides language plpgsql security definer set search_path to 'public' as $function$
declare r public.rides;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  update public.rides set status = 'in_progress', started_at = coalesce(started_at, now())
  where id = p_ride_id and rider_id = auth.uid() and status in ('accepted','arriving','arrived')
  returning * into r;
  if r.id is null then raise exception 'لا يمكن بدء الرحلة في حالتها الحالية'; end if;
  return r;
end; $function$;

create or replace function public.rate_captain(p_ride_id uuid, p_rating integer)
returns rides language plpgsql security definer set search_path to 'public' as $function$
declare r public.rides;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'تقييم غير صالح'; end if;
  update public.rides set rider_rating = p_rating
  where id = p_ride_id and rider_id = auth.uid() and status = 'completed' and rider_rating is null
  returning * into r;
  if r.id is null then raise exception 'لا يمكن تقييم هذه الرحلة'; end if;
  return r;
end; $function$;

grant execute on function public.captain_accept_ride(uuid), public.rider_start_ride(uuid), public.rate_captain(uuid, integer) to authenticated;
revoke execute on function public.captain_accept_ride(uuid), public.rider_start_ride(uuid), public.rate_captain(uuid, integer) from anon, public;

drop policy if exists "rides rider start assigned" on public.rides;
drop policy if exists "rides captain accept requested" on public.rides;
drop policy if exists "rides captain update terminal status" on public.rides;
