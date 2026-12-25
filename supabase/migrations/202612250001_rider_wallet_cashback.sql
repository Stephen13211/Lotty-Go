begin;

-- Lotty Go rider rewards wallet. This is an internal, non-withdrawable ride-credit
-- ledger; it is not a Paystack balance and never calls Paystack.
create table if not exists public.rider_wallets (
  rider_id uuid primary key references auth.users(id) on delete cascade,
  balance numeric(12,2) not null default 0,
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rider_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('cashback_credit','refund_reversal','wallet_redemption','admin_adjustment')),
  amount numeric(12,2) not null check (amount <> 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  source_ride_id uuid references public.rides(id) on delete restrict,
  description text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists rider_wallet_ledger_ride_entry_uidx
  on public.rider_wallet_ledger(source_ride_id, entry_type)
  where source_ride_id is not null;

create index if not exists rider_wallet_ledger_rider_created_idx
  on public.rider_wallet_ledger(rider_id, created_at desc);

alter table public.rider_wallets enable row level security;
alter table public.rider_wallet_ledger enable row level security;

drop policy if exists rider_wallets_read_own on public.rider_wallets;
create policy rider_wallets_read_own on public.rider_wallets
  for select to authenticated using (auth.uid() = rider_id);

drop policy if exists rider_wallet_ledger_read_own on public.rider_wallet_ledger;
create policy rider_wallet_ledger_read_own on public.rider_wallet_ledger
  for select to authenticated using (auth.uid() = rider_id);

-- No authenticated client can directly mint, alter, or delete wallet credits.
revoke insert, update, delete on public.rider_wallets from anon, authenticated;
revoke insert, update, delete on public.rider_wallet_ledger from anon, authenticated;
grant select on public.rider_wallets, public.rider_wallet_ledger to authenticated;

-- Keep the existing driver split at 82/18. Cashback is carved out of Lotty Go's
-- 18% share, so the driver's 82% is never reduced.
create or replace function public.set_lotty_payment_split()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.driver_share := round(new.total_fare * 0.82, 2);
  new.lotty_share := new.total_fare - new.driver_share;
  return new;
end;
$$;

-- Credit cashback only after a completed card ride has a confirmed paid status.
-- The unique ride/type index makes webhook retries idempotent.
create or replace function public.apply_rider_cashback_from_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ride_status text;
  v_cashback numeric(12,2);
  v_inserted_id uuid;
begin
  if new.payment_method <> 'card' then
    return new;
  end if;

  select status into v_ride_status
    from public.rides
   where id = new.ride_id;

  if new.collection_status = 'paid'
     and new.refund_status is distinct from 'processed'
     and v_ride_status = 'completed' then
    v_cashback := round(new.total_fare * 0.05, 2);

    if v_cashback > 0 then
      insert into public.rider_wallets (rider_id, balance)
      values (new.rider_id, 0)
      on conflict (rider_id) do nothing;

      insert into public.rider_wallet_ledger
        (rider_id, entry_type, amount, source_ride_id, description)
      values
        (new.rider_id, 'cashback_credit', v_cashback, new.ride_id,
         '5% cashback for completed card-paid ride')
      on conflict (source_ride_id, entry_type)
        where source_ride_id is not null
      do nothing
      returning id into v_inserted_id;

      if v_inserted_id is not null then
        update public.rider_wallets
           set balance = balance + v_cashback,
               updated_at = now()
         where rider_id = new.rider_id;
      end if;
    end if;
  end if;

  -- If a previously rewarded card ride is later fully refunded, reverse its
  -- reward once. A negative balance is carried forward and offsets future
  -- cashback rather than requiring a Paystack wallet top-up.
  if new.refund_status = 'processed'
     and old.refund_status is distinct from 'processed' then
    select amount into v_cashback
      from public.rider_wallet_ledger
     where source_ride_id = new.ride_id
       and entry_type = 'cashback_credit';

    if v_cashback is not null and v_cashback > 0 then
      insert into public.rider_wallet_ledger
        (rider_id, entry_type, amount, source_ride_id, description)
      values
        (new.rider_id, 'refund_reversal', -v_cashback, new.ride_id,
         'Cashback reversed after ride payment refund')
      on conflict (source_ride_id, entry_type)
        where source_ride_id is not null
      do nothing
      returning id into v_inserted_id;

      if v_inserted_id is not null then
        update public.rider_wallets
           set balance = balance - v_cashback,
               updated_at = now()
         where rider_id = new.rider_id;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists payments_apply_rider_cashback on public.payments;
create trigger payments_apply_rider_cashback
after update of collection_status, refund_status on public.payments
for each row
when (
  (new.collection_status = 'paid' and old.collection_status is distinct from 'paid')
  or (new.refund_status = 'processed' and old.refund_status is distinct from 'processed')
)
execute function public.apply_rider_cashback_from_payment();

revoke all on function public.apply_rider_cashback_from_payment() from public, anon, authenticated;

commit;
