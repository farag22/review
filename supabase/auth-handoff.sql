-- Google sign-in handoff: system browser stores the session under a secret one-time nonce,
-- the app (WebView) claims it. No deep link needed.
create table if not exists public.auth_handoff (
  nonce text primary key,
  access_token text not null,
  refresh_token text not null,
  created_at timestamptz not null default now()
);
alter table public.auth_handoff enable row level security;
revoke all on public.auth_handoff from anon, authenticated;

create or replace function public.auth_handoff_put(p_nonce text, p_access text, p_refresh text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_nonce is null or length(p_nonce) < 32 then raise exception 'bad nonce'; end if;
  delete from public.auth_handoff where created_at < now() - interval '10 minutes';
  insert into public.auth_handoff(nonce, access_token, refresh_token) values (p_nonce, p_access, p_refresh)
  on conflict (nonce) do nothing;
end $$;

create or replace function public.auth_handoff_claim(p_nonce text)
returns table(access_token text, refresh_token text) language plpgsql security definer set search_path = public as $$
begin
  if p_nonce is null or length(p_nonce) < 32 then return; end if;
  return query
    delete from public.auth_handoff h
    where h.nonce = p_nonce and h.created_at > now() - interval '10 minutes'
    returning h.access_token, h.refresh_token;
end $$;

grant execute on function public.auth_handoff_put(text,text,text) to authenticated;
grant execute on function public.auth_handoff_claim(text) to anon, authenticated;
