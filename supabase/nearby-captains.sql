-- Sahil Drive: كباتن قريبون لخريطة الراكب (تجربة أوبر/كريم).
-- دالة آمنة (security definer) ترجع مواقع الكباتن المتصلين فقط بدون أي بيانات شخصية:
-- لا اسم، لا تليفون، لا رقم سيارة. المعرّف مُبعثر ويتغير يوميًا.
-- آمنة للتشغيل أكثر من مرة. لا تمس أي بيانات موجودة.

create or replace function public.nearby_captains(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision default 10
)
returns table (
  id text,
  lat double precision,
  lng double precision,
  heading double precision,
  ride_type text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    md5(d.id::text || to_char(now()::date, 'YYYY-MM-DD')) as id,
    d.current_lat as lat,
    d.current_lng as lng,
    coalesce(d.heading, 0) as heading,
    coalesce(nullif(d.ride_type, ''), nullif(d.vehicle_type, ''), 'car') as ride_type
  from public.drivers d
  where d.is_online = true
    and d.current_lat is not null
    and d.current_lng is not null
    and (d.locked is not true)
    and (d.location_updated_at is null or d.location_updated_at > now() - interval '45 minutes')
    and (
      6371 * acos(
        greatest(-1, least(1,
          cos(radians(p_lat)) * cos(radians(d.current_lat)) *
          cos(radians(d.current_lng) - radians(p_lng)) +
          sin(radians(p_lat)) * sin(radians(d.current_lat))
        ))
      )
    ) <= greatest(p_radius_km, 0.5)
  order by (
      6371 * acos(
        greatest(-1, least(1,
          cos(radians(p_lat)) * cos(radians(d.current_lat)) *
          cos(radians(d.current_lng) - radians(p_lng)) +
          sin(radians(p_lat)) * sin(radians(d.current_lat))
        ))
      )
    ) asc
  limit 40;
$$;

revoke all on function public.nearby_captains(double precision, double precision, double precision) from public;
grant execute on function public.nearby_captains(double precision, double precision, double precision) to anon, authenticated;
