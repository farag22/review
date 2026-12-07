-- Sahil Drive: flat 10% platform commission (Farag's decision, Dec 7 2026).
-- Settlement (settle_completed_ride) already uses 10%; this aligns the pricing config/quote/admin page.
-- Previous value was 15 (backup tag backup-before-commission-10-2026-12-07). Old rides are not changed.
update public.pricing_settings set commission_mode='percent', commission_value=10 where id='default';
alter table public.pricing_settings alter column commission_value set default 10;
alter table public.pricing_vehicle_rules alter column commission_value set default 10;
