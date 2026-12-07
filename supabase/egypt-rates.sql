update public.pricing_vehicle_rules r set passenger_base=v.b, passenger_per_km=v.k, passenger_per_min=v.m, passenger_min_fare=v.mn, commission_mode='percent', commission_value=10
from (values ('scooter',6,2.3,0.10,10),('motorcycle',7,2.6,0.12,12),('tuktuk',7,2.8,0.15,12),('economy',12,4.0,0.35,25),('masseya',14,4.6,0.45,30),('comfort',18,5.4,0.55,35)) as v(t,b,k,m,mn)
where r.ride_type=v.t and r.zone_id is null;
