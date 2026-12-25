begin;

-- A cash ride is collected by the driver in full. Record Lotty Go's 18%
-- as a receivable until the platform actually receives that commission.
create table if not exists public.driver_commission_ledger (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references auth.users(id) on delete restrict,
  ride_id uuid not null references public.rides(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  entry_type text not null default 'cash_commission_due'
    check (entry_type = 'cash_commission_due'),
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  status text not null default 'outstanding'
    check (status in ('outstanding','settled','written_off')),
  settled_at timestamptz,
  settlement_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint driver_commission_ledger_ride_key unique (ride_id),
  constraint driver_commission_ledger_payment_key unique (payment_id)
);

create index if not exists driver_commission_ledger_driver_status_idx
  on public.driver_commission_ledger (driver_id, status, created_at);

alter table public.driver_commission_ledger enable row level security;
revoke all on public.driver_commission_ledger from anon, authenticated;

-- The trigger is the source of truth for the 82/18 split on all new payment rows.
create or replace function public.set_lotty_payment_split()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.driver_share := round(new.total_fare * 0.82, 2);
  new.lotty_share := new.total_fare - new.driver_share;
  return new;
end;
$$;

-- Confirming cash collection records the full rider collection and creates
-- an outstanding commission receivable. It does not pretend Lotty Go has
-- already received the 18%.
create or replace function public.confirm_cash_payment(p_ride_id uuid)
returns table(payment_id uuid, driver_share numeric, lotty_share numeric, settlement_status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ride public.rides%rowtype;
  v_payment public.payments%rowtype;
  v_driver_share numeric(12,2);
  v_lotty_share numeric(12,2);
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  select * into v_ride
  from public.rides
  where id = p_ride_id
    and driver_id = auth.uid()
    and status = 'completed'
    and payment_method = 'cash'
  for update;

  if not found then
    raise exception 'Only the assigned driver can confirm cash for a completed cash trip';
  end if;

  if v_ride.cash_collected_at is not null then
    select * into v_payment from public.payments where ride_id = p_ride_id;
    if not found then
      raise exception 'Cash collection is recorded but its payment record is missing. Contact support.';
    end if;
    if v_payment.lotty_share > 0 then
      insert into public.driver_commission_ledger
        (driver_id, ride_id, payment_id, amount)
      values (v_ride.driver_id, v_ride.id, v_payment.id, v_payment.lotty_share)
      on conflict (ride_id) do nothing;
    end if;
    return query select v_payment.id, v_payment.driver_share, v_payment.lotty_share, v_payment.lotty_settlement_status;
    return;
  end if;

  v_driver_share := round(v_ride.fare * 0.82, 2);
  v_lotty_share := v_ride.fare - v_driver_share;

  insert into public.payments (
    ride_id, rider_id, driver_id, total_fare, payment_method,
    driver_share, lotty_share, currency, gateway, collection_status,
    driver_payout_status, lotty_settlement_status, paid_at
  ) values (
    v_ride.id, v_ride.rider_id, v_ride.driver_id, v_ride.fare, 'cash',
    v_driver_share, v_lotty_share, 'ZAR', 'cash', 'paid',
    'paid', case when v_lotty_share > 0 then 'pending' else 'not_ready' end,
    clock_timestamp()
  )
  on conflict (ride_id) do update set
    total_fare = excluded.total_fare,
    payment_method = 'cash',
    driver_share = excluded.driver_share,
    lotty_share = excluded.lotty_share,
    collection_status = 'paid',
    driver_payout_status = 'paid',
    lotty_settlement_status = case
      when payments.lotty_settlement_status = 'paid' then 'paid'
      else 'pending'
    end,
    paid_at = coalesce(payments.paid_at, excluded.paid_at)
  returning * into v_payment;

  update public.rides
  set payment_status = 'paid',
      cash_collected_at = clock_timestamp(),
      cash_collected_by = auth.uid()
  where id = p_ride_id;

  if v_payment.lotty_share > 0 then
    insert into public.driver_commission_ledger
      (driver_id, ride_id, payment_id, amount)
    values (v_ride.driver_id, v_ride.id, v_payment.id, v_payment.lotty_share)
    on conflict (ride_id) do nothing;
  end if;

  return query select v_payment.id, v_payment.driver_share, v_payment.lotty_share, v_payment.lotty_settlement_status;
end;
$$;

-- Only an administrator may mark the cash commission received. This records
-- a real off-platform collection; it does not initiate a Paystack transfer.
create or replace function public.admin_mark_cash_commission_received(p_payment_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments%rowtype;
  v_ledger public.driver_commission_ledger%rowtype;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') <> 'admin' then
    raise exception 'Administrator access required';
  end if;

  select * into v_payment
  from public.payments
  where id = p_payment_id
    and payment_method = 'cash'
    and collection_status = 'paid'
  for update;

  if not found then
    raise exception 'Cash commission not found or cash collection not confirmed';
  end if;

  select * into v_ledger
  from public.driver_commission_ledger
  where payment_id = p_payment_id
  for update;

  if not found then
    raise exception 'Cash commission ledger entry not found';
  end if;

  if v_ledger.status = 'settled' and v_payment.lotty_settlement_status = 'paid' then
    return;
  end if;

  if v_ledger.status <> 'outstanding' then
    raise exception 'Cash commission is not outstanding';
  end if;

  update public.driver_commission_ledger
  set status = 'settled',
      settled_at = clock_timestamp(),
      updated_at = clock_timestamp()
  where id = v_ledger.id;

  update public.payments
  set lotty_settlement_status = 'paid'
  where id = p_payment_id;
end;
$$;

revoke all on function public.confirm_cash_payment(uuid) from public, anon;
grant execute on function public.confirm_cash_payment(uuid) to authenticated;
revoke all on function public.admin_mark_cash_commission_received(uuid) from public, anon, authenticated;
grant execute on function public.admin_mark_cash_commission_received(uuid) to authenticated;

commit;
