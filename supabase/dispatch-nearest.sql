-- Nearest-first dispatch: a request is offered to ONE captain at a time (nearest first, 25 s each).
create table if not exists public.ride_dispatch (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  rank int not null,
  distance_km numeric,
  status text not null default 'queued' check (status in ('queued','offered','declined','expired','accepted','closed')),
  offered_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz default now(),
  unique (ride_id, driver_id)
);
create index if not exists ride_dispatch_ride_idx on public.ride_dispatch(ride_id, rank);
alter table public.ride_dispatch enable row level security;
drop policy if exists "driver reads own dispatch" on public.ride_dispatch;
create policy "driver reads own dispatch" on public.ride_dispatch for select using (driver_id = (select public.current_driver_id()));
drop policy if exists "rider reads dispatch of own ride" on public.ride_dispatch;
create policy "rider reads dispatch of own ride" on public.ride_dispatch for select using (public.is_ride_owner(ride_id));
revoke all on public.ride_dispatch from anon;
grant select on public.ride_dispatch to authenticated;

create or replace function public.dispatch_build(p_ride_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.rides;
begin
  select * into r from public.rides where id = p_ride_id and status = 'requested' and driver_id is null;
  if r.id is null then return; end if;
  delete from public.ride_dispatch where ride_id = r.id;
  insert into public.ride_dispatch(ride_id, driver_id, rank, distance_km)
  select r.id, x.id, row_number() over (order by x.dist nulls last, x.id), x.dist from (
    select d.id,
      case when coalesce(d.current_lat, d.lat) is null then null else
        6371 * acos(least(1, greatest(-1, cos(radians(r.pickup_lat)) * cos(radians(coalesce(d.current_lat, d.lat))) * cos(radians(coalesce(d.current_lng, d.lng)) - radians(r.pickup_lng)) + sin(radians(r.pickup_lat)) * sin(radians(coalesce(d.current_lat, d.lat)))))) end as dist
    from public.drivers d
    where d.is_online is true and d.status = 'approved' and d.user_id is not null
      and coalesce(d.locked, false) = false and coalesce(d.debt, 0) < 300
      and (d.ride_type is null or r.ride_type is null or d.ride_type = r.ride_type)
      and not exists (select 1 from public.rides a where a.driver_id = d.id and a.status in ('accepted','arriving','arrived','in_progress'))
    order by 2 nulls last limit 5
  ) x;
end $$;

-- Moves every waiting request to its next captain when the current one declined or ran out of time.
create or replace function public.dispatch_tick() returns void language plpgsql security definer set search_path to 'public' as $$
declare rid uuid; nxt public.ride_dispatch;
begin
  update public.ride_dispatch set status = 'expired' where status = 'offered' and expires_at <= now();
  update public.ride_dispatch d set status = 'closed' where d.status in ('queued','offered')
    and not exists (select 1 from public.rides r where r.id = d.ride_id and r.status = 'requested' and r.driver_id is null);
  for rid in
    select r.id from public.rides r where r.status = 'requested' and r.driver_id is null
      and exists (select 1 from public.ride_dispatch q where q.ride_id = r.id and q.status = 'queued')
      and not exists (select 1 from public.ride_dispatch o where o.ride_id = r.id and o.status = 'offered')
  loop
    update public.ride_dispatch set status = 'offered', offered_at = now(), expires_at = now() + interval '25 seconds'
    where id = (select id from public.ride_dispatch where ride_id = rid and status = 'queued' order by rank limit 1)
    returning * into nxt;
    if nxt.id is not null then
      begin
        perform net.http_post(url := 'https://xckmtyvpehoriwteugnq.supabase.co/functions/v1/send-push',
          headers := jsonb_build_object('Content-Type','application/json','x-push-secret','sahil-push-e51f0a7c9d2b48f3'),
          body := jsonb_build_object('type','ride_requested','ride_id',rid,'driver_id',nxt.driver_id));
      exception when others then null; end;
    end if;
  end loop;
end $$;
grant execute on function public.dispatch_tick() to authenticated;
revoke execute on function public.dispatch_tick() from anon, public;

create or replace function public.trg_dispatch_new_ride() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status = 'requested' and new.driver_id is null then
    perform public.dispatch_build(new.id);
    perform public.dispatch_tick();
  end if;
  return new;
end $$;
drop trigger if exists trg_dispatch_new_ride on public.rides;
create trigger trg_dispatch_new_ride after insert on public.rides for each row execute function public.trg_dispatch_new_ride();

-- Captain says "no" to the request he currently holds.
create or replace function public.captain_decline_ride(p_ride_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update public.ride_dispatch set status = 'declined' where ride_id = p_ride_id and status = 'offered' and driver_id = public.current_driver_id();
  perform public.dispatch_tick();
end $$;
grant execute on function public.captain_decline_ride(uuid) to authenticated;
revoke execute on function public.captain_decline_ride(uuid) from anon, public;

-- What the rider sees: searching (with how many captains were tried) or exhausted.
create or replace function public.ride_dispatch_state(p_ride_id uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_total int; v_open int; v_status text;
begin
  select status into v_status from public.rides where id = p_ride_id and rider_id = auth.uid();
  if v_status is null then return jsonb_build_object('state','unknown'); end if;
  if v_status <> 'requested' then return jsonb_build_object('state', v_status); end if;
  perform public.dispatch_tick();
  select count(*), count(*) filter (where status in ('queued','offered')) into v_total, v_open from public.ride_dispatch where ride_id = p_ride_id;
  return jsonb_build_object('state', case when v_open > 0 then 'searching' else 'exhausted' end, 'total', v_total, 'open', v_open);
end $$;
grant execute on function public.ride_dispatch_state(uuid) to authenticated;
revoke execute on function public.ride_dispatch_state(uuid) from anon, public;

-- Rider taps "try again": rebuild the nearest-first queue.
create or replace function public.rider_retry_dispatch(p_ride_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from public.rides where id = p_ride_id and rider_id = auth.uid() and status = 'requested') then raise exception 'الطلب غير متاح'; end if;
  perform public.dispatch_build(p_ride_id);
  perform public.dispatch_tick();
end $$;
grant execute on function public.rider_retry_dispatch(uuid) to authenticated;
revoke execute on function public.rider_retry_dispatch(uuid) from anon, public;

-- A captain sees a request only while it is HIS turn.
drop policy if exists "captains read requested rides" on public.rides;
drop policy if exists "rides captain select requested" on public.rides;
create policy "captain sees request only on his turn" on public.rides for select using (
  status = 'requested' and driver_id is null and exists (
    select 1 from public.ride_dispatch d where d.ride_id = rides.id and d.status = 'offered' and d.expires_at > now()
      and d.driver_id = (select public.current_driver_id())));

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
  if not exists (select 1 from public.ride_dispatch where ride_id = p_ride_id and driver_id = v_driver.id and status = 'offered' and expires_at > now()) then
    raise exception 'الطلب لم يعد عندك (انتهى وقتك أو قبله كابتن آخر)';
  end if;
  update public.rides set driver_id = v_driver.id, status = 'accepted', accepted_at = now()
  where id = p_ride_id and status = 'requested' and driver_id is null
  returning * into r;
  if r.id is null then raise exception 'تم قبول الطلب من كابتن آخر'; end if;
  update public.ride_dispatch set status = case when driver_id = v_driver.id then 'accepted' else 'closed' end
    where ride_id = p_ride_id and status in ('offered','queued','accepted');
  return r;
end; $function$;

-- Stop the old "push every captain" trigger branch; dispatch_tick pushes only the captain whose turn it is.
create or replace function public.trg_notify_ride_push() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_type text;
begin
  if TG_OP = 'UPDATE' and new.status is distinct from old.status
        and new.status in ('accepted','arriving','arrived','in_progress','completed','cancelled') then
    v_type := 'ride_status';
  else
    return new;
  end if;
  perform net.http_post(
    url := 'https://xckmtyvpehoriwteugnq.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', 'sahil-push-e51f0a7c9d2b48f3'),
    body := jsonb_build_object('type', v_type, 'ride_id', new.id, 'status', new.status));
  return new;
end $$;
create extension if not exists pg_cron;
select cron.unschedule('dispatch-tick') where exists (select 1 from cron.job where jobname='dispatch-tick');
select cron.schedule('dispatch-tick', '10 seconds', 'select public.dispatch_tick()');
