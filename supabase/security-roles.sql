-- Sahil Drive: close the self-promotion to admin hole.
-- Safe to run more than once. Does not delete or change existing data.

-- 1) Signup trigger: role comes only from a fixed whitelist (rider/captain), never admin.
--    A captain signup is allowed (it is self-service), admin is never granted from user metadata.
create or replace function public.handle_new_user()
returns trigger as $$
declare
  v_role text := case when (new.raw_user_meta_data ->> 'role') = 'captain' then 'captain' else 'rider' end;
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    v_role
  )
  on conflict (id) do update
    set full_name = coalesce(excluded.full_name, public.profiles.full_name),
        phone = coalesce(excluded.phone, public.profiles.phone);

  insert into public.wallets (user_id, balance)
  values (new.id, 0)
  on conflict (user_id) do nothing;

  insert into public.payment_methods (user_id, type, label, is_default)
  values (new.id, 'cash', 'نقدًا', true)
  on conflict do nothing;

  if v_role = 'captain' then
    insert into public.drivers (user_id, full_name, phone, car_model, plate_number, ride_type)
    values (
      new.id,
      new.raw_user_meta_data ->> 'full_name',
      nullif(new.raw_user_meta_data ->> 'phone', ''),
      new.raw_user_meta_data ->> 'car_model',
      new.raw_user_meta_data ->> 'plate_number',
      nullif(new.raw_user_meta_data ->> 'ride_type', '')
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- 2) Guard: a signed-in user can never set or change role to admin, and cannot change
--    their own role at all. Only an existing admin (or the database owner / service role) can.
create or replace function public.guard_profile_role()
returns trigger as $$
begin
  -- service role / SQL editor / migrations have no auth.uid()
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.role, 'rider') not in ('rider', 'captain') and not public.is_admin() then
      new.role := 'rider';
    end if;
    if new.role is null then new.role := 'rider'; end if;
    return new;
  end if;
  if new.role is distinct from old.role and not public.is_admin() then
    new.role := old.role;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

-- 3) Keep the existing admin account as admin.
update public.profiles p
set role = 'admin'
from auth.users u
where u.id = p.id and lower(u.email) = 'farag20014@gmail.com';
