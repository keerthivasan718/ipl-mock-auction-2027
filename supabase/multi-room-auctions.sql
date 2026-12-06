-- Room-scoped auction sessions. Run after the room, auth, bid-validation, and unsold-auction scripts.

create table if not exists public.auction_rooms (
  room_id text primary key default gen_random_uuid()::text,
  join_code text not null unique,
  room_name text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'live', 'paused', 'complete')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.auction_room_members (
  room_id text not null references public.auction_rooms(room_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'player' check (role in ('player', 'host', 'owner')),
  franchise text check (franchise in ('CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, franchise)
);

create table if not exists public.auction_room_unsold_selections (
  room_id text not null references public.auction_rooms(room_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  franchise text not null,
  selected_player_ids jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

alter table public.auction_rooms enable row level security;
alter table public.auction_room_members enable row level security;
alter table public.auction_room_unsold_selections enable row level security;

create or replace function public.is_auction_room_member(p_room_id text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid()
  );
$$;
revoke all on function public.is_auction_room_member(text) from public;
grant execute on function public.is_auction_room_member(text) to authenticated;

drop policy if exists "Auction members can read rooms" on public.auction_rooms;
create policy "Auction members can read rooms"
  on public.auction_rooms for select to authenticated
  using (public.is_auction_room_member(room_id));
drop policy if exists "Auction members can read room membership" on public.auction_room_members;
create policy "Auction members can read room membership"
  on public.auction_room_members for select to authenticated
  using (public.is_auction_room_member(room_id));
drop policy if exists "Prototype room state read" on public.auction_room_state;
drop policy if exists "Authenticated users can read auction room" on public.auction_room_state;
drop policy if exists "Auction members can read room state" on public.auction_room_state;
create policy "Auction members can read room state"
  on public.auction_room_state for select to authenticated
  using (public.is_auction_room_member(room_id));

revoke insert, update, delete on public.auction_rooms from anon, authenticated;
revoke insert, update, delete on public.auction_room_members from anon, authenticated;
revoke all on public.auction_room_unsold_selections from anon, authenticated;
revoke insert, update, delete on public.auction_room_state from anon, authenticated;
grant select on public.auction_rooms, public.auction_room_members, public.auction_room_state to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.auction_room_state;
exception
  when duplicate_object then null;
end
$$;

drop policy if exists "Host can read unsold selections" on public.auction_unsold_selections;
revoke all on public.auction_unsold_selections from anon, authenticated;

create or replace function public.create_auction_room(p_room_name text, p_initial_state jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_room_id text := gen_random_uuid()::text;
  v_join_code text;
  v_room_name text := left(trim(coalesce(p_room_name, '')), 60);
  v_state jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to create an auction'; end if;
  if v_room_name = '' then raise exception 'Enter an auction name'; end if;
  if p_initial_state is null or jsonb_typeof(p_initial_state) <> 'object' then raise exception 'Auction setup is invalid'; end if;

  loop
    v_join_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.auction_rooms where join_code = v_join_code);
  end loop;

  v_state := p_initial_state || jsonb_build_object(
    'currentPlayerIndex', 0,
    'bidTeam', '',
    'purchases', '[]'::jsonb,
    'bidHistory', '[]'::jsonb,
    'hostAnnouncement', '',
    'unsoldPlayers', '[]'::jsonb,
    'bidTimer', jsonb_build_object(
      'durationSeconds', 10,
      'remainingSeconds', 10,
      'deadlineMs', null,
      'running', false,
      'paused', false
    ),
    'auctionStarted', false,
    'playerOrderIds', '[]'::jsonb,
    'lotResult', null,
    'unsoldAuctionStarted', false,
    'finalUnsoldAuctionPlayers', '[]'::jsonb
  );

  insert into public.auction_rooms(room_id, join_code, room_name, created_by)
  values (v_room_id, v_join_code, v_room_name, auth.uid());
  insert into public.auction_room_members(room_id, user_id, role)
  values (v_room_id, auth.uid(), 'host');
  insert into public.auction_room_state(room_id, state)
  values (v_room_id, v_state);

  return jsonb_build_object(
    'room_id', v_room_id,
    'join_code', v_join_code,
    'room_name', v_room_name,
    'status', 'lobby',
    'role', 'host',
    'franchise', null
  );
end;
$$;
revoke all on function public.create_auction_room(text, jsonb) from public;
grant execute on function public.create_auction_room(text, jsonb) to authenticated;

create or replace function public.join_auction_room(p_join_code text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_room public.auction_rooms%rowtype;
  v_member public.auction_room_members%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to join an auction'; end if;
  if length(trim(coalesce(p_join_code, ''))) <> 10 then raise exception 'Enter the 10-character auction code'; end if;
  select * into v_room from public.auction_rooms
    where join_code = upper(trim(coalesce(p_join_code, '')));
  if v_room.room_id is null then raise exception 'Auction code not found'; end if;

  insert into public.auction_room_members(room_id, user_id, role)
  values (v_room.room_id, auth.uid(), 'player')
  on conflict (room_id, user_id) do nothing;
  select * into v_member from public.auction_room_members
    where room_id = v_room.room_id and user_id = auth.uid();

  return jsonb_build_object(
    'room_id', v_room.room_id,
    'join_code', v_room.join_code,
    'room_name', v_room.room_name,
    'status', v_room.status,
    'role', v_member.role,
    'franchise', v_member.franchise
  );
end;
$$;
revoke all on function public.join_auction_room(text) from public;
grant execute on function public.join_auction_room(text) to authenticated;

create or replace function public.list_my_auction_rooms()
returns table(room_id text, join_code text, room_name text, role text, franchise text, status text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select r.room_id, r.join_code, r.room_name, m.role, m.franchise, r.status, r.created_at
  from public.auction_rooms r
  join public.auction_room_members m on m.room_id = r.room_id
  where m.user_id = auth.uid()
  order by r.created_at desc;
$$;
revoke all on function public.list_my_auction_rooms() from public;
grant execute on function public.list_my_auction_rooms() to authenticated;

create or replace function public.get_auction_room_members(p_room_id text)
returns table(user_id uuid, owner_name text, role text, franchise text)
language sql stable security definer set search_path = public
as $$
  select m.user_id,
         coalesce(nullif(u.raw_user_meta_data->>'display_name',''), nullif(u.raw_user_meta_data->>'name',''), 'Auction member') as owner_name,
         m.role, m.franchise
  from public.auction_room_members m
  join auth.users u on u.id = m.user_id
  where m.room_id = p_room_id and public.is_auction_room_member(p_room_id)
  order by case when m.role = 'host' then 0 when m.franchise is not null then 1 else 2 end, m.franchise nulls last;
$$;
revoke all on function public.get_auction_room_members(text) from public;
grant execute on function public.get_auction_room_members(text) to authenticated;

create or replace function public.claim_auction_franchise(p_room_id text, p_franchise text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_status text;
begin
  if auth.uid() is null then raise exception 'Sign in to choose a franchise'; end if;
  if p_franchise is not null and p_franchise not in ('CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG') then
    raise exception 'Invalid franchise';
  end if;

  select status into v_status from public.auction_rooms where room_id = p_room_id for update;
  if v_status is null then raise exception 'Auction room not found'; end if;
  if v_status <> 'lobby' then raise exception 'Franchises can only be changed before the auction starts'; end if;
  select role into v_role from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid() for update;
  if v_role is null then raise exception 'Join this auction before choosing a franchise'; end if;

  update public.auction_room_members
  set franchise = p_franchise,
      role = case when role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end
  where room_id = p_room_id and user_id = auth.uid();

  return jsonb_build_object(
    'role', case when v_role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end,
    'franchise', p_franchise
  );
exception
  when unique_violation then
    raise exception 'That franchise has just been selected. Choose another available team.';
end;
$$;
revoke all on function public.claim_auction_franchise(text, text) from public;
grant execute on function public.claim_auction_franchise(text, text) to authenticated;

create or replace function public.remove_auction_franchise_owner(p_room_id text, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_actor_role text;
  v_room_status text;
  v_franchise text;
begin
  select status into v_room_status from public.auction_rooms where room_id = p_room_id for update;
  if v_room_status is null then raise exception 'Auction room not found'; end if;
  if v_room_status <> 'lobby' then raise exception 'Owners can only be removed before the auction starts'; end if;
  select role into v_actor_role from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid();
  if v_actor_role is distinct from 'host' then raise exception 'Only this auction Host can remove an owner'; end if;
  select franchise into v_franchise from public.auction_room_members
    where room_id = p_room_id and user_id = p_user_id and role = 'owner' for update;
  if v_franchise is null then raise exception 'Franchise owner was not found'; end if;
  update public.auction_room_members
  set franchise = null, role = 'player'
  where room_id = p_room_id and user_id = p_user_id and role = 'owner';
  return jsonb_build_object('user_id', p_user_id, 'franchise', v_franchise, 'role', 'player');
end;
$$;
revoke all on function public.remove_auction_franchise_owner(text, uuid) from public;
grant execute on function public.remove_auction_franchise_owner(text, uuid) to authenticated;

create or replace function public.set_auction_room_timer(p_room_id text, p_seconds integer)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_room_status text;
  v_state jsonb;
  v_running boolean;
  v_paused boolean;
  v_timer jsonb;
begin
  select role into v_role from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid();
  if v_role is distinct from 'host' then raise exception 'Only this auction Host can change the timer'; end if;
  if p_seconds is null or p_seconds < 5 or p_seconds > 60 then raise exception 'Timer must be between 5 and 60 seconds'; end if;
  select status into v_room_status from public.auction_rooms where room_id = p_room_id for update;
  if v_room_status is null then raise exception 'Auction room not found'; end if;
  select state into v_state from public.auction_room_state where room_id = p_room_id for update;
  if v_state is null then raise exception 'Auction room state was not found'; end if;

  v_running := coalesce((v_state->'bidTimer'->>'running')::boolean, false);
  v_paused := coalesce((v_state->'bidTimer'->>'paused')::boolean, false);
  v_timer := jsonb_build_object(
    'durationSeconds', p_seconds,
    'remainingSeconds', p_seconds,
    'deadlineMs', case when v_running then floor(extract(epoch from clock_timestamp() + make_interval(secs => p_seconds)) * 1000)::bigint else null end,
    'running', v_running,
    'paused', v_paused
  );
  v_state := jsonb_set(v_state, '{bidTimer}', v_timer, true);
  update public.auction_room_state set state = v_state, updated_at = now() where room_id = p_room_id;
  return v_state;
end;
$$;
revoke all on function public.set_auction_room_timer(text, integer) from public;
grant execute on function public.set_auction_room_timer(text, integer) to authenticated;

create or replace function public.sync_auction_room_state_for_room(p_room_id text, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_franchise text;
  v_room_status text;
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
  v_timer_seconds integer;
begin
  if v_uid is null then raise exception 'Sign in to sync the auction room'; end if;
  select role, franchise into v_role, v_franchise
    from public.auction_room_members where room_id = p_room_id and user_id = v_uid;
  if v_role is null then raise exception 'Join this auction room first'; end if;

  select status into v_room_status from public.auction_rooms where room_id = p_room_id for update;
  if v_room_status is null then raise exception 'Auction room not found'; end if;
  select state into v_current from public.auction_room_state where room_id = p_room_id for update;
  if v_current is null then raise exception 'Auction room state is not initialized'; end if;

  if v_role = 'host' then
    if jsonb_typeof(p_state) <> 'object' then raise exception 'Auction state is invalid'; end if;
    update public.auction_room_state set state = p_state, updated_at = now() where room_id = p_room_id;
    update public.auction_rooms
    set status = case
      when coalesce((p_state->>'auctionStarted')::boolean, false) = false then 'lobby'
      when coalesce((p_state->>'currentPlayerIndex')::integer, 0) >= jsonb_array_length(coalesce(p_state->'playerOrderIds', '[]'::jsonb)) then 'complete'
      when coalesce((p_state->'bidTimer'->>'running')::boolean, false) then 'live'
      else 'paused'
    end,
    updated_at = now()
    where room_id = p_room_id;
    return p_state;
  end if;

  if v_role <> 'owner' or v_franchise is null then
    raise exception 'Only a franchise owner or the Host can update auction state';
  end if;
  if v_room_status <> 'live' then raise exception 'Bidding is not open right now'; end if;
  if coalesce((v_current->>'auctionStarted')::boolean, false) = false then raise exception 'The Host has not started the auction'; end if;

  v_current_bid := (v_current->>'currentBid')::numeric;
  v_proposed_bid := (p_state->>'currentBid')::numeric;
  if p_state->>'bidTeam' <> v_franchise then raise exception 'You may only bid for your claimed franchise'; end if;
  if coalesce(v_current->>'bidTeam', '') = v_franchise then
    raise exception 'Your franchise is already leading. Wait for another franchise to bid.';
  end if;
  if coalesce(v_current->>'bidTeam', '') = '' then
    v_expected_next := v_current_bid;
  else
    v_increment := case when v_current_bid < 200 then 10 when v_current_bid < 1000 then 20 else 25 end;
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
  if v_purse < v_proposed_bid / 100 then raise exception 'Your franchise purse is insufficient for this bid'; end if;

  select id::text, player_name, country into v_player_id, v_player_name, v_player_country
  from public.players
  where id::text = (v_current->'playerOrderIds'->>((v_current->>'currentPlayerIndex')::integer));
  if v_player_id is null then
    select id::text, player_name, country into v_player_id, v_player_name, v_player_country
    from public.players order by list_serial asc offset ((v_current->>'currentPlayerIndex')::integer) limit 1;
  end if;
  if v_player_id is null then raise exception 'The nominated player could not be found'; end if;
  v_is_overseas := position('india' in lower(coalesce(v_player_country,''))) = 0;
  select count(*) into v_squad_used from jsonb_array_elements(v_purchases) item where item->>'team' = v_franchise;
  v_squad_used := 25 - (v_team_setup->>'squadSlots')::integer + v_squad_used;
  if v_squad_used >= 25 then raise exception 'Your franchise squad capacity is full'; end if;
  select count(*) into v_overseas_used from jsonb_array_elements(v_purchases) item
  where item->>'team' = v_franchise and position('india' in lower(coalesce(item->>'country',''))) = 0;
  v_overseas_used := 8 - (v_team_setup->>'osSlots')::integer + v_overseas_used;
  if v_is_overseas and v_overseas_used >= 8 then raise exception 'Your franchise overseas-player limit is full'; end if;

  v_timer_seconds := greatest(5, least(60, coalesce(nullif(v_current->'bidTimer'->>'durationSeconds', '')::integer, 10)));
  update public.auction_room_state
  set state = v_current || jsonb_build_object(
    'currentBid', v_proposed_bid,
    'bidTeam', v_franchise,
    'bidTimer', jsonb_build_object(
      'durationSeconds', v_timer_seconds,
      'remainingSeconds', v_timer_seconds,
      'deadlineMs', floor(extract(epoch from clock_timestamp() + make_interval(secs => v_timer_seconds)) * 1000)::bigint,
      'running', true,
      'paused', false
    ),
    'bidHistory',
      (case when jsonb_typeof(v_current->'bidHistory') = 'array' then v_current->'bidHistory' else '[]'::jsonb end)
      || jsonb_build_array(jsonb_build_object(
        'playerId', v_player_id,
        'playerName', coalesce(v_player_name, ''),
        'playerIndex', (v_current->>'currentPlayerIndex')::integer,
        'team', v_franchise,
        'amountLakh', v_proposed_bid,
        'createdAt', now()
      ))
  ), updated_at = now()
  where room_id = p_room_id;
  return (select state from public.auction_room_state where room_id = p_room_id);
end;
$$;
revoke all on function public.sync_auction_room_state_for_room(text, jsonb) from public;
grant execute on function public.sync_auction_room_state_for_room(text, jsonb) to authenticated;

create or replace function public.reset_auction_room_for_room(p_room_id text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_room_status text;
  v_state jsonb;
begin
  select role into v_role from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid();
  if v_role is distinct from 'host' then raise exception 'Only this auction Host can reset the room'; end if;
  select status into v_room_status from public.auction_rooms where room_id = p_room_id for update;
  if v_room_status is null then raise exception 'Auction room not found'; end if;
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
    'bidHistory', '[]'::jsonb,
    'hostAnnouncement', '',
    'unsoldPlayers', '[]'::jsonb,
    'bidTimer', '{"durationSeconds":10,"remainingSeconds":10,"deadlineMs":null,"running":false,"paused":false}'::jsonb,
    'auctionStarted', false,
    'playerOrderIds', '[]'::jsonb,
    'lotResult', null,
    'unsoldAuctionStarted', false,
    'finalUnsoldAuctionPlayers', '[]'::jsonb
  );
  update public.auction_room_state set state = v_state, updated_at = now() where room_id = p_room_id;
  delete from public.auction_room_unsold_selections where room_id = p_room_id;
  update public.auction_rooms set status = 'lobby', updated_at = now() where room_id = p_room_id;
  return v_state;
end;
$$;
revoke all on function public.reset_auction_room_for_room(text) from public;
grant execute on function public.reset_auction_room_for_room(text) to authenticated;

create or replace function public.submit_unsold_selection_for_room(p_room_id text, p_player_ids jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_franchise text;
  v_unsold jsonb;
  v_count integer;
begin
  if v_uid is null then raise exception 'Sign in to submit unsold selections'; end if;
  select role, franchise into v_role, v_franchise
  from public.auction_room_members where room_id = p_room_id and user_id = v_uid;
  if v_role is null or v_role not in ('owner', 'host') then raise exception 'Only a franchise owner may submit player selections'; end if;
  if v_role = 'owner' and v_franchise is null then raise exception 'Select a franchise before submitting players'; end if;
  if v_role = 'host' and v_franchise is null then v_franchise := 'HOST'; end if;
  if jsonb_typeof(p_player_ids) <> 'array' then raise exception 'Selections must be a JSON array'; end if;
  select count(*) into v_count from jsonb_array_elements(p_player_ids);
  if v_count > 10 then raise exception 'Select no more than 10 players'; end if;
  if (select count(distinct value) from jsonb_array_elements(p_player_ids)) <> v_count then
    raise exception 'Duplicate player selections are not allowed';
  end if;

  select state->'unsoldPlayers' into v_unsold
  from public.auction_room_state where room_id = p_room_id;
  if v_unsold is null then raise exception 'Unsold player list is not available'; end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_player_ids) selected(id)
    where not exists (
      select 1 from jsonb_array_elements(coalesce(v_unsold, '[]'::jsonb)) item
      where item->>'playerId' = selected.id
    )
  ) then raise exception 'Selections may only include players in the unsold list'; end if;

  insert into public.auction_room_unsold_selections(room_id, user_id, franchise, selected_player_ids, submitted_at)
  values (p_room_id, v_uid, v_franchise, p_player_ids, now())
  on conflict (room_id, user_id) do update
  set franchise = excluded.franchise,
      selected_player_ids = excluded.selected_player_ids,
      submitted_at = excluded.submitted_at;
  return jsonb_build_object('franchise', v_franchise, 'selected_player_ids', p_player_ids);
end;
$$;
revoke all on function public.submit_unsold_selection_for_room(text, jsonb) from public;
grant execute on function public.submit_unsold_selection_for_room(text, jsonb) to authenticated;

create or replace function public.get_unsold_selections_for_room(p_room_id text)
returns table(franchise text, selected_player_ids jsonb, submitted_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid() and role = 'host'
  ) then raise exception 'Only this auction Host can view selections'; end if;
  return query
    select s.franchise, s.selected_player_ids, s.submitted_at
    from public.auction_room_unsold_selections s
    where s.room_id = p_room_id
    order by s.franchise;
end;
$$;
revoke all on function public.get_unsold_selections_for_room(text) from public;
grant execute on function public.get_unsold_selections_for_room(text) to authenticated;

create or replace function public.create_unsold_auction_list_for_room(p_room_id text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_unsold jsonb;
  v_selected_ids text[];
  v_final_list jsonb;
begin
  if not exists (
    select 1 from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid() and role = 'host'
  ) then raise exception 'Only this auction Host can create the final list'; end if;
  select state->'unsoldPlayers' into v_unsold
  from public.auction_room_state where room_id = p_room_id;
  if v_unsold is null then raise exception 'Unsold player list is not available'; end if;
  select coalesce(array_agg(distinct selected_id), array[]::text[])
  into v_selected_ids
  from public.auction_room_unsold_selections selections
  cross join lateral jsonb_array_elements_text(selections.selected_player_ids) as selected(selected_id)
  where selections.room_id = p_room_id;
  select coalesce(jsonb_agg(item order by item_order), '[]'::jsonb)
  into v_final_list
  from jsonb_array_elements(v_unsold) with ordinality as unsold(item, item_order)
  where item->>'playerId' = any(v_selected_ids);
  return v_final_list;
end;
$$;
revoke all on function public.create_unsold_auction_list_for_room(text) from public;
grant execute on function public.create_unsold_auction_list_for_room(text) to authenticated;

revoke all on function public.sync_auction_room_state(jsonb) from public, anon, authenticated;
revoke all on function public.claim_franchise(text) from public, anon, authenticated;
revoke all on function public.get_franchise_owners() from public, anon, authenticated;
revoke all on function public.remove_franchise_owner(uuid) from public, anon, authenticated;
revoke all on function public.reset_auction_room() from public, anon, authenticated;
revoke all on function public.submit_unsold_selection(jsonb) from public, anon, authenticated;
revoke all on function public.get_unsold_selections() from public, anon, authenticated;
revoke all on function public.create_unsold_auction_list() from public, anon, authenticated;
