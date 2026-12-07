-- Sahil Drive: فرض حدود محافظة القليوبية على الخادم (وليس فقط في التطبيق).
-- ترجير قبل إنشاء أي رحلة يرفض نقطة انطلاق أو وصول خارج المحافظة.
-- آمن للتشغيل أكثر من مرة. لا يمس أي بيانات موجودة (INSERT فقط، لا يؤثر على الرحلات القديمة).

create or replace function public.assert_ride_within_qalyubia()
returns trigger
language plpgsql
as $$
begin
  if new.pickup_lat is not null and new.pickup_lng is not null then
    if not (new.pickup_lat between 30.00 and 30.70 and new.pickup_lng between 30.90 and 31.55) then
      raise exception 'outside_service_area: pickup point is outside Qalyubia governorate';
    end if;
  end if;
  if new.dropoff_lat is not null and new.dropoff_lng is not null then
    if not (new.dropoff_lat between 30.00 and 30.70 and new.dropoff_lng between 30.90 and 31.55) then
      raise exception 'outside_service_area: dropoff point is outside Qalyubia governorate';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ride_within_qalyubia on public.rides;
create trigger trg_ride_within_qalyubia
  before insert on public.rides
  for each row execute function public.assert_ride_within_qalyubia();
