-- A rider can only have one open ride at a time. Requests that sat 'requested' for over 15 minutes don't block.
create or replace function public.assert_single_open_ride() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status in ('requested','accepted','arriving','arrived','in_progress') and new.scheduled_at is null then
    if exists (select 1 from public.rides r where r.rider_id = new.rider_id and r.id <> new.id
      and ((r.status = 'requested' and r.requested_at > now() - interval '15 minutes')
        or r.status in ('accepted','arriving','arrived','in_progress'))) then
      raise exception 'عندك رحلة شغالة بالفعل. أنهِها أو الغِها قبل طلب رحلة جديدة';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_single_open_ride on public.rides;
create trigger trg_single_open_ride before insert on public.rides for each row execute function public.assert_single_open_ride();
