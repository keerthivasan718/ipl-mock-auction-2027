-- IPL Mock Auction: shared auction room state (prototype)
-- Run this in Supabase SQL Editor for the project connected to the Vercel app.
-- Reads are public; all writes are handled by the role-checked RPC in auction-auth-setup.sql.

create table if not exists public.auction_room_state (
  room_id text primary key default 'main',
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.auction_room_state enable row level security;

drop policy if exists "Prototype room state read" on public.auction_room_state;
create policy "Prototype room state read"
  on public.auction_room_state
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Prototype room state write" on public.auction_room_state;
drop policy if exists "Prototype room state update" on public.auction_room_state;
drop policy if exists "Authenticated users can read auction room" on public.auction_room_state;
drop policy if exists "Authenticated users can update auction room" on public.auction_room_state;
drop policy if exists "Anyone can update auction room" on public.auction_room_state;
drop policy if exists "Authenticated users can insert auction room" on public.auction_room_state;
drop policy if exists "Anyone can insert auction room" on public.auction_room_state;
drop policy if exists "Prototype room state read" on public.auction_room_state;
create policy "Prototype room state read"
  on public.auction_room_state
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete on public.auction_room_state from anon, authenticated;
grant select on public.auction_room_state to anon, authenticated;

-- Seed the main room once; the app will populate state on its first save.
insert into public.auction_room_state (room_id, state)
values ('main', '{}'::jsonb)
on conflict (room_id) do nothing;

-- Enable Supabase Realtime for this table (safe to run again).
do $$
begin
  alter publication supabase_realtime add table public.auction_room_state;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
