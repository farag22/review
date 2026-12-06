-- Sahil Drive: remove "anyone can read/write" policies left over from early testing.
-- Specific policies (own rows, assigned captain, admin) stay in place.
drop policy if exists "Enable insert/update for users on profiles" on public.profiles;
drop policy if exists "Enable read access for all users on profiles" on public.profiles;
-- this one let ANY captain read ALL profiles; "driver reads rider of own ride" already covers real need
drop policy if exists "captains read assigned rider profiles" on public.profiles;
drop policy if exists "Enable insert/update/delete for users on rides" on public.rides;
drop policy if exists "Enable read access for all users on rides" on public.rides;
alter table public.captain_locations enable row level security;
drop policy if exists "Enable read/write access on captain_locations" on public.captain_locations;
