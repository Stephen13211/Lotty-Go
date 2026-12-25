begin;

-- Reserve a record of the portion of each ride paid with existing wallet credits.
-- Cashback is calculated only on the card-funded portion, never on wallet credit.
alter table public.payments
  add column if not exists wallet_applied_amount numeric(10,2) not null default 0;

alter table public.payments
  drop constraint if exists payments_wallet_applied_amount_check;

alter table public.payments
  add constraint payments_wallet_applied_amount_check
  check (wallet_applied_amount >= 0 and wallet_applied_amount <= total_fare);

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
  v_card_paid numeric(12,2);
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
    v_card_paid := greatest(new.total_fare - coalesce(new.wallet_applied_amount, 0), 0);
    v_cashback := round(v_card_paid * 0.05, 2);

    if v_cashback > 0 then
      insert into public.rider_wallets (rider_id, balance)
      values (new.rider_id, 0)
      on conflict (rider_id) do nothing;

      insert into public.rider_wallet_ledger
        (rider_id, entry_type, amount, source_ride_id, description)
      values
        (new.rider_id, 'cashback_credit', v_cashback, new.ride_id,
         '5% cashback on the card-paid portion of a completed ride')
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

revoke all on function public.apply_rider_cashback_from_payment() from public, anon, authenticated;

commit;
