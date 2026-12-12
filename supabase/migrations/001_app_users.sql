-- CircuitX app users — one row per sign-in identity (email or wallet address).
-- Apply in Supabase SQL editor or: psql "$SUPABASE_DIRECT_CONNECTION_STRING_URL?sslmode=require" -f ...

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'circuitx_app') then
    create role circuitx_app nologin;
  end if;
end
$$;

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  -- Stable identity key: email:<addr> | evm:<addr> | solana:<addr> | starknet:<addr>
  external_id text not null unique,
  signin_method text not null
    check (signin_method in ('email', 'evm', 'solana', 'starknet')),
  -- Present for email sign-in (and optionally also linked on wallet users).
  email text,
  -- Present for wallet sign-in (evm / solana / starknet address used at login).
  address text,
  privy_user_id text unique,
  starknet_wallet text,
  trading_address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_signin_at timestamptz not null default now(),
  constraint app_users_identity_present check (
    email is not null or address is not null or privy_user_id is not null
  )
);

create index if not exists app_users_signin_method_idx on public.app_users (signin_method);
create index if not exists app_users_email_idx on public.app_users (lower(email)) where email is not null;
create index if not exists app_users_address_idx on public.app_users (lower(address)) where address is not null;
create index if not exists app_users_last_signin_idx on public.app_users (last_signin_at desc);

create or replace function public.set_app_users_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists app_users_set_updated_at on public.app_users;
create trigger app_users_set_updated_at
  before update on public.app_users
  for each row
  execute function public.set_app_users_updated_at();

alter table public.app_users enable row level security;

-- Server connects as postgres / pooler role; revoke anon/authenticated writes.
revoke all on table public.app_users from anon, authenticated;
grant select, insert, update on table public.app_users to circuitx_app;
grant usage on schema public to circuitx_app;

comment on table public.app_users is 'CircuitX users keyed by sign-in method (email or wallet address).';
comment on column public.app_users.external_id is 'Unique identity: email:… | evm:… | solana:… | starknet:…';
comment on column public.app_users.signin_method is 'How the user authenticated: email | evm | solana | starknet';
