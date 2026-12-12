-- Custom short referral nickname (optional). Wallet address remains the default code.

alter table public.app_users
  add column if not exists referral_code text;

create unique index if not exists app_users_referral_code_unique
  on public.app_users (lower(referral_code))
  where referral_code is not null;

comment on column public.app_users.referral_code is 'Optional short invite nickname; wallet address remains the default invite code';
