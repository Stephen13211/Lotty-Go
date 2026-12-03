create table if not exists public.rider_saved_cards (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references auth.users(id) on delete cascade,
  authorization_code text not null,
  card_signature text not null,
  last4 text not null,
  exp_month text,
  exp_year text,
  brand text,
  card_type text,
  bank text,
  reusable boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rider_id, card_signature)
);
create index if not exists rider_saved_cards_rider_idx on public.rider_saved_cards(rider_id, created_at desc);
alter table public.rider_saved_cards enable row level security;
revoke all on public.rider_saved_cards from anon, authenticated;
grant delete on public.rider_saved_cards to authenticated;
drop policy if exists "Riders can delete their saved cards" on public.rider_saved_cards;
create policy "Riders can delete their saved cards" on public.rider_saved_cards for delete to authenticated using (auth.uid() = rider_id);

create table if not exists public.rider_card_setup_sessions (
 reference text primary key,
 rider_id uuid not null references auth.users(id) on delete cascade,
 amount numeric not null default 1.00,
 status text not null default 'initializing',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.rider_card_setup_sessions enable row level security;
revoke all on public.rider_card_setup_sessions from anon, authenticated;
