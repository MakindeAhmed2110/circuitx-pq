-- Referral program: invite links are circuitx.trade/r/<wallet_address>

alter table public.app_users
  add column if not exists referred_by_code text,
  add column if not exists referred_by_user_id uuid references public.app_users (id),
  add column if not exists invite_count integer not null default 0;

create index if not exists app_users_trading_address_idx
  on public.app_users (lower(trading_address))
  where trading_address is not null;

create index if not exists app_users_starknet_wallet_idx
  on public.app_users (lower(starknet_wallet))
  where starknet_wallet is not null;

create index if not exists app_users_referred_by_idx
  on public.app_users (referred_by_user_id)
  where referred_by_user_id is not null;

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.app_users (id) on delete cascade,
  invitee_id uuid not null references public.app_users (id) on delete cascade,
  invite_code text not null,
  created_at timestamptz not null default now(),
  constraint referrals_invitee_unique unique (invitee_id),
  constraint referrals_no_self check (inviter_id <> invitee_id)
);

create index if not exists referrals_inviter_idx on public.referrals (inviter_id, created_at desc);

alter table public.referrals enable row level security;
revoke all on table public.referrals from anon, authenticated;
grant select, insert, update on table public.referrals to circuitx_app;

comment on column public.app_users.referred_by_code is 'Invite code (wallet address) the user joined with';
comment on column public.app_users.invite_count is 'Number of successful referrals attributed to this user';
comment on table public.referrals is 'One row per invitee who connected via an invite link';
