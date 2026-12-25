begin;

-- Preserve Lotty Go's agreed driver/platform split: 82% driver, 18% Lotty Go.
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

commit;
