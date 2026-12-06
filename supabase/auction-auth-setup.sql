-- IPL Mock Auction: authentication and franchise-role foundation
-- Run this in Supabase SQL Editor before deploying the role-aware frontend.

create table if not exists public.auction_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'player' check (role in ('player','host','owner')),
  franchise text unique check (franchise in ('CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG')),
  created_at timestamptz not null default now()
);

alter table public.auction_profiles enable row level security;

drop policy if exists "Users can read their own profile" on public.auction_profiles;
create policy "Users can read their own profile"
  on public.auction_profiles for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users cannot directly edit profiles" on public.auction_profiles;
-- No authenticated insert/update/delete policies: profile role/franchise changes
-- must be performed through controlled database functions or the SQL editor.

create or replace function public.create_auction_profile()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.auction_profiles(user_id, role)
  values (new.id, 'player')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_auction_profile on auth.users;
create trigger on_auth_user_created_auction_profile
  after insert on auth.users
  for each row execute function public.create_auction_profile();

-- Backfill accounts that existed before this trigger was installed.
insert into public.auction_profiles(user_id, role)
select id, 'player' from auth.users
on conflict (user_id) do nothing;

create or replace function public.claim_franchise(p_franchise text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_franchise text;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_franchise is not null and p_franchise not in ('CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG') then
    raise exception 'Invalid franchise';
  end if;

  select role, franchise into v_role, v_franchise
  from public.auction_profiles where user_id = auth.uid() for update;

  if v_role not in ('host','owner','player') then
    raise exception 'This account cannot claim a franchise';
  end if;
  -- Permit a team switch only when the destination franchise is not occupied by another account.
  if p_franchise is not null and exists (select 1 from public.auction_profiles where franchise = p_franchise and user_id <> auth.uid()) then
    raise exception 'This franchise is already selected by another owner';
  end if;

  -- Passing NULL allows an owner to release their own team and return to player/spectator status.
  update public.auction_profiles
  set franchise = p_franchise,
      role = case when role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end
  where user_id = auth.uid();

  return jsonb_build_object('role',case when v_role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end,'franchise',p_franchise);
end;
$$;

revoke all on function public.claim_franchise(text) from public;
grant execute on function public.claim_franchise(text) to authenticated;

-- New room creators are assigned the Host role within their auction room.


-- Secure shared-room writes. Authenticated users may read the live room;
-- writes go through this SECURITY DEFINER RPC so the role and bid are checked
-- while the single room row is locked.
alter table public.auction_room_state enable row level security;
drop policy if exists "Authenticated users can read auction room" on public.auction_room_state;
drop policy if exists "Prototype room state read" on public.auction_room_state;
drop policy if exists "Prototype room state write" on public.auction_room_state;
drop policy if exists "Prototype room state update" on public.auction_room_state;
create policy "Authenticated users can read auction room"
  on public.auction_room_state for select to authenticated using (true);
drop policy if exists "Authenticated users can update auction room" on public.auction_room_state;
drop policy if exists "Anyone can update auction room" on public.auction_room_state;
drop policy if exists "Authenticated users can insert auction room" on public.auction_room_state;
drop policy if exists "Anyone can insert auction room" on public.auction_room_state;
revoke insert, update, delete on public.auction_room_state from anon, authenticated;

create or replace function public.sync_auction_room_state(p_state jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_franchise text;
  v_current jsonb;
  v_current_bid numeric;
  v_proposed_bid numeric;
  v_expected_next numeric;
  v_increment numeric;
  v_team_setup jsonb;
  v_purchases jsonb;
  v_squad_used integer;
  v_overseas_used integer;
  v_is_overseas boolean;
  v_player_id text;
  v_player_name text;
  v_player_country text;
  v_purse numeric;
begin
  if v_uid is null then raise exception 'Sign in to sync auction room'; end if;
  select role, franchise into v_role, v_franchise
    from public.auction_profiles where user_id = v_uid;
  if v_role is null then raise exception 'Auction profile not found'; end if;

  select state into v_current from public.auction_room_state
    where room_id = 'main' for update;
  if v_current is null then raise exception 'Auction room state is not initialized'; end if;

  -- The Host is authoritative for the complete auction state; owners are limited to validated bids below.
  if v_role = 'host' then
    update public.auction_room_state
      set state = p_state, updated_at = now()
      where room_id = 'main';
    return p_state;
  end if;

  if v_role <> 'owner' or v_franchise is null then
    raise exception 'Only franchise owners and the host can update auction state';
  end if;

  v_current_bid := (v_current->>'currentBid')::numeric;
  v_proposed_bid := (p_state->>'currentBid')::numeric;
  if p_state->>'bidTeam' <> v_franchise then
    raise exception 'You may only bid for your claimed franchise (%).', v_franchise;
  end if;

  -- Reject self-raising and accept the base price for the first bid.
  if coalesce(v_current->>'bidTeam', '') = v_franchise then
    raise exception 'Your franchise is already leading. Wait for another franchise to bid.';
  end if;
  if coalesce(v_current->>'bidTeam', '') = '' then
    v_expected_next := v_current_bid;
  else
    v_increment := case when v_current_bid < 200 then 10
                        when v_current_bid < 1000 then 20
                        else 25 end;
    v_expected_next := v_current_bid + v_increment;
  end if;
  if v_proposed_bid is distinct from v_expected_next then
    raise exception 'Bid is stale: the current price changed. Refresh and try again.';
  end if;

  v_team_setup := v_current->'teamSetup'->v_franchise;
  v_purchases := coalesce(v_current->'purchases', '[]'::jsonb);
  if v_team_setup is null or coalesce(v_team_setup->>'purse','') = ''
     or coalesce(v_team_setup->>'squadSlots','') = ''
     or coalesce(v_team_setup->>'osSlots','') = '' then
    raise exception 'Host has not completed setup for your franchise';
  end if;
  v_purse := (v_team_setup->>'purse')::numeric;
  if v_purse < v_proposed_bid / 100 then
    raise exception 'Your franchise purse is insufficient for this bid';
  end if;

  -- The frontend may shuffle players by playerOrderIds. Resolve the nominated player
  -- from that shared order instead of assuming list_serial matches the live index.
  select id::text, player_name, country into v_player_id, v_player_name, v_player_country from public.players
    where id::text = (v_current->'playerOrderIds'->>((v_current->>'currentPlayerIndex')::integer));
  -- Fallback for legacy room state that has no shuffled player order.
  if v_player_id is null then
    select id::text, player_name, country into v_player_id, v_player_name, v_player_country from public.players
      order by list_serial asc offset ((v_current->>'currentPlayerIndex')::integer) limit 1;
  end if;
  v_is_overseas := position('india' in lower(coalesce(v_player_country,''))) = 0;
  select count(*) into v_squad_used from jsonb_array_elements(v_purchases) item
    where item->>'team' = v_franchise;
  v_squad_used := 25 - (v_team_setup->>'squadSlots')::integer + v_squad_used;
  if v_squad_used >= 25 then raise exception 'Your franchise squad capacity is full'; end if;
  select count(*) into v_overseas_used from jsonb_array_elements(v_purchases) item
    where item->>'team' = v_franchise
      and position('india' in lower(coalesce(item->>'country',''))) = 0;
  v_overseas_used := 8 - (v_team_setup->>'osSlots')::integer + v_overseas_used;
  if v_is_overseas and v_overseas_used >= 8 then
    raise exception 'Your franchise overseas-player limit is full';
  end if;

  update public.auction_room_state
    set state = v_current || jsonb_build_object(
      'currentBid', v_proposed_bid,
      'bidTeam', v_franchise,
      'bidTimer', jsonb_build_object(
        'durationSeconds', 10,
        'remainingSeconds', 10,
        'deadlineMs', floor(extract(epoch from clock_timestamp() + interval '10 seconds') * 1000)::bigint,
        'running', true,
        'paused', false
      ),
      'bidHistory',
        (case
          when jsonb_typeof(v_current->'bidHistory') = 'array' then v_current->'bidHistory'
          else '[]'::jsonb
        end) || jsonb_build_array(jsonb_build_object(
          'playerId', v_player_id,
          'playerName', coalesce(v_player_name, ''),
          'playerIndex', (v_current->>'currentPlayerIndex')::integer,
          'team', v_franchise,
          'amountLakh', v_proposed_bid,
          'createdAt', now()
        ))
    ), updated_at = now()
    where room_id = 'main';
  return (select state from public.auction_room_state where room_id = 'main');
end;
$$;

revoke all on function public.sync_auction_room_state(jsonb) from public;
grant execute on function public.sync_auction_room_state(jsonb) to authenticated;


-- Host-only action to release a franchise claim held by another owner.
create or replace function public.remove_franchise_owner(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_franchise text;
begin
  select role into v_role from public.auction_profiles where user_id = auth.uid();
  if v_role <> 'host' then raise exception 'Only the Host can remove a franchise owner'; end if;
  select role, franchise into v_role, v_franchise
    from public.auction_profiles where user_id = p_user_id for update;
  if v_role is null then raise exception 'Owner account not found'; end if;
  if v_role = 'host' then raise exception 'The Host cannot be removed from a franchise'; end if;
  if v_franchise is null then raise exception 'This account has no selected franchise'; end if;
  update public.auction_profiles set franchise = null, role = 'player' where user_id = p_user_id;
  return jsonb_build_object('user_id',p_user_id,'franchise',v_franchise,'role','player');
end;
$$;
revoke all on function public.remove_franchise_owner(uuid) from public;
grant execute on function public.remove_franchise_owner(uuid) to authenticated;

-- Public franchise occupancy lookup for host and signed-in participants.
drop function if exists public.get_franchise_owners();
create or replace function public.get_franchise_owners()
returns table(franchise text, owner_name text, user_id uuid, role text)
language sql security definer set search_path = public
as $$
  select ap.franchise,
         coalesce(nullif(u.raw_user_meta_data->>'display_name',''), nullif(u.raw_user_meta_data->>'name',''), u.email, 'Owner') as owner_name,
         ap.user_id,
         ap.role
  from public.auction_profiles ap
  join auth.users u on u.id = ap.user_id
  where ap.role in ('owner','host') and ap.franchise is not null
  order by ap.franchise;
$$;
revoke all on function public.get_franchise_owners() from public;
grant execute on function public.get_franchise_owners() to authenticated;


-- Preload the confirmed auction starting balances and vacant roster slots.
-- Only initialize an unstarted room; never overwrite an auction already in progress.
update public.auction_room_state
set state = jsonb_set(
  coalesce(state, '{}'::jsonb),
  '{teamSetup}',
  '{
    "CSK":{"purse":"56.30","squadSlots":"5","osSlots":"3"},
    "MI":{"purse":"38.15","squadSlots":"11","osSlots":"3"},
    "RCB":{"purse":"20.25","squadSlots":"6","osSlots":"2"},
    "KKR":{"purse":"57.60","squadSlots":"5","osSlots":"1"},
    "DC":{"purse":"54.45","squadSlots":"8","osSlots":"3"},
    "SRH":{"purse":"51.45","squadSlots":"9","osSlots":"3"},
    "RR":{"purse":"27.05","squadSlots":"6","osSlots":"3"},
    "PBKS":{"purse":"16.80","squadSlots":"6","osSlots":"3"},
    "GT":{"purse":"19.40","squadSlots":"2","osSlots":"2"},
    "LSG":{"purse":"47.50","squadSlots":"9","osSlots":"3"}
  }'::jsonb,
  true
),
updated_at = now()
where room_id = 'main'
  and coalesce((state->>'auctionStarted')::boolean, false) = false;

-- Host-only reset: clear franchise selections while preserving Host account role,
-- and atomically restore shared auction room to its initial state.
create or replace function public.reset_auction_room()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_state jsonb;
begin
  select role into v_role from public.auction_profiles where user_id = auth.uid();
  if v_role <> 'host' then raise exception 'Only the Host can reset the auction'; end if;

  update public.auction_profiles
  set franchise = null
  where role in ('owner','host');

  v_state := jsonb_build_object(
    'teamSetup', '{
      "CSK":{"purse":"56.30","squadSlots":"5","osSlots":"3"},
      "MI":{"purse":"38.15","squadSlots":"11","osSlots":"3"},
      "RCB":{"purse":"20.25","squadSlots":"6","osSlots":"2"},
      "KKR":{"purse":"57.60","squadSlots":"5","osSlots":"1"},
      "DC":{"purse":"54.45","squadSlots":"8","osSlots":"3"},
      "SRH":{"purse":"51.45","squadSlots":"9","osSlots":"3"},
      "RR":{"purse":"27.05","squadSlots":"6","osSlots":"3"},
      "PBKS":{"purse":"16.80","squadSlots":"6","osSlots":"3"},
      "GT":{"purse":"19.40","squadSlots":"2","osSlots":"2"},
      "LSG":{"purse":"47.50","squadSlots":"9","osSlots":"3"}
    }'::jsonb,
    'currentPlayerIndex', 0,
    'currentBid', 0,
    'bidTeam', '',
    'purchases', '[]'::jsonb,
    'unsoldPlayers', '[]'::jsonb,
    'bidTimer', '{"durationSeconds":10,"remainingSeconds":10,"deadlineMs":null,"running":false,"paused":false}'::jsonb,
    'auctionStarted', false,
    'playerOrderIds', '[]'::jsonb,
    'lotResult', null
  );

  update public.auction_room_state set state = v_state, updated_at = now() where room_id = 'main';
  return v_state;
end;
$$;
revoke all on function public.reset_auction_room() from public;
grant execute on function public.reset_auction_room() to authenticated;

