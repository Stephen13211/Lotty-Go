begin;

-- Store both the Lotty Go recommendation and the rider's chosen offer.
alter table public.rides
  add column if not exists recommended_fare numeric(10,2),
  add column if not exists fare_offer_type text not null default 'recommended';

update public.rides
set recommended_fare = fare
where recommended_fare is null;

alter table public.rides
  alter column recommended_fare set not null,
  drop constraint if exists rides_fare_offer_type_check,
  add constraint rides_fare_offer_type_check
    check (fare_offer_type in ('recommended','rider_offer')),
  drop constraint if exists rides_recommended_fare_positive_check,
  add constraint rides_recommended_fare_positive_check
    check (recommended_fare > 0);

create or replace function public.validate_ride_fare_offer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.recommended_fare is null then
    new.recommended_fare := new.fare;
  end if;
  if new.fare_offer_type is null then
    new.fare_offer_type := 'recommended';
  end if;
  if new.recommended_fare <= 0 or new.fare <= 0 then
    raise exception 'A valid fare is required';
  end if;
  if new.fare < round(new.recommended_fare * 0.85, 2)
     or new.fare > round(new.recommended_fare * 1.25, 2) then
    raise exception 'The rider offer must be between 85% and 125% of the recommended fare';
  end if;
  if new.fare_offer_type not in ('recommended','rider_offer') then
    raise exception 'Invalid fare offer type';
  end if;
  return new;
end;
$$;

drop trigger if exists rides_validate_fare_offer on public.rides;
create trigger rides_validate_fare_offer
before insert on public.rides
for each row execute function public.validate_ride_fare_offer();

-- Lock the agreed fare snapshot after booking. The only permitted increase is
-- the existing, separately disclosed waiting fee when the driver starts the trip.
create or replace function public.guard_ride_fare_snapshot()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.recommended_fare is distinct from old.recommended_fare
     or new.fare_offer_type is distinct from old.fare_offer_type then
    raise exception 'The fare quote cannot be changed after the ride is requested';
  end if;

  if new.fare is distinct from old.fare then
    if current_setting('lotty.internal_ride_update', true) = 'on'
       and old.status = 'accepted'
       and new.status = 'in_progress'
       and new.waiting_fee_amount >= old.waiting_fee_amount
       and new.fare = old.fare + (new.waiting_fee_amount - old.waiting_fee_amount) then
      return new;
    end if;
    raise exception 'The agreed ride fare is locked';
  end if;
  return new;
end;
$$;

drop trigger if exists rides_guard_fare_snapshot on public.rides;
create trigger rides_guard_fare_snapshot
before update on public.rides
for each row execute function public.guard_ride_fare_snapshot();

revoke all on function public.validate_ride_fare_offer() from public, anon, authenticated;
revoke all on function public.guard_ride_fare_snapshot() from public, anon, authenticated;

-- Cash is collected by the driver, but Lotty Go's 18% remains due and is
-- recorded in the payment ledger just like the card split.
create or replace function public.confirm_cash_payment(p_ride_id uuid)
returns table(payment_id uuid, driver_share numeric, lotty_share numeric, settlement_status text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ride public.rides%rowtype;
  v_payment public.payments%rowtype;
  v_driver_share numeric(10,2);
  v_lotty_share numeric(10,2);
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
    'paid', 'pending', clock_timestamp()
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

  return query select v_payment.id, v_payment.driver_share, v_payment.lotty_share, v_payment.lotty_settlement_status;
end;
$$;

revoke all on function public.confirm_cash_payment(uuid) from public, anon;
grant execute on function public.confirm_cash_payment(uuid) to authenticated;

commit;
