begin;
alter table public.payments
  add column if not exists refund_amount numeric(10,2) not null default 0,
  add column if not exists refund_status text not null default 'not_applicable',
  add column if not exists refund_reference text,
  add column if not exists refund_reason text,
  add column if not exists refund_initiated_at timestamptz;
alter table public.payments drop constraint if exists payments_refund_status_check;
alter table public.payments add constraint payments_refund_status_check
  check (refund_status in ('not_applicable','pending','processing','needs_attention','processed','failed'));
create unique index if not exists payments_refund_reference_uidx
  on public.payments(refund_reference) where refund_reference is not null;
comment on column public.payments.refund_status is 'Provider-confirmed refund lifecycle; processed means Paystack reports processed, not necessarily bank credit received.';
commit;