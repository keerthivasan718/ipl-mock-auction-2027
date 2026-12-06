-- Allow participants to join a team after the auction starts and support shared franchise ownership.
-- Run once in the Supabase SQL Editor for existing deployments.

alter table public.auction_room_members
  drop constraint if exists auction_room_members_room_id_franchise_key;

create index if not exists auction_room_members_room_franchise_idx
  on public.auction_room_members(room_id, franchise);

create or replace function public.claim_auction_franchise(p_room_id text, p_franchise text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
  v_room_status text;
begin
  if auth.uid() is null then raise exception 'Sign in to choose a franchise'; end if;
  if p_franchise is not null and p_franchise not in ('CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG') then
    raise exception 'Invalid franchise';
  end if;

  select status into v_room_status from public.auction_rooms where room_id = p_room_id for update;
  if v_room_status is null then raise exception 'Auction room not found'; end if;
  select role into v_role from public.auction_room_members
    where room_id = p_room_id and user_id = auth.uid() for update;
  if v_role is null then raise exception 'Join this auction before choosing a franchise'; end if;

  -- Multiple members may select the same team. They all bid for its shared purse and squad.
  update public.auction_room_members
  set franchise = p_franchise,
      role = case when role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end
  where room_id = p_room_id and user_id = auth.uid();

  return jsonb_build_object(
    'role', case when v_role = 'host' then 'host' when p_franchise is null then 'player' else 'owner' end,
    'franchise', p_franchise
  );
end;
$$;
revoke all on function public.claim_auction_franchise(text, text) from public, anon;
grant execute on function public.claim_auction_franchise(text, text) to authenticated;

-- Correct idle rooms now. Live auctions retain their current financial state.
update public.auction_room_state
set state = jsonb_set(
  jsonb_set(state, '{teamSetup,CSK}', '{"purse":"56.30","squadSlots":"5","osSlots":"3"}'::jsonb, true),
  '{teamSetup,KKR}', '{"purse":"57.60","squadSlots":"5","osSlots":"1"}'::jsonb, true
), updated_at = now()
where coalesce((state->>'auctionStarted')::boolean, false) = false;

-- Ensure future host resets restore the requested starting balances.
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
    'currentPlayerIndex', 0, 'currentBid', 0, 'bidTeam', '',
    'purchases', '[]'::jsonb, 'bidHistory', '[]'::jsonb, 'hostAnnouncement', '',
    'unsoldPlayers', '[]'::jsonb,
    'bidTimer', '{"durationSeconds":10,"remainingSeconds":10,"deadlineMs":null,"running":false,"paused":false}'::jsonb,
    'auctionStarted', false, 'playerOrderIds', '[]'::jsonb, 'lotResult', null,
    'unsoldAuctionStarted', false, 'finalUnsoldAuctionPlayers', '[]'::jsonb
  );
  update public.auction_room_state set state = v_state, updated_at = now() where room_id = p_room_id;
  delete from public.auction_room_unsold_selections where room_id = p_room_id;
  update public.auction_rooms set status = 'lobby', updated_at = now() where room_id = p_room_id;
  return v_state;
end;
$$;
revoke all on function public.reset_auction_room_for_room(text) from public, anon;
grant execute on function public.reset_auction_room_for_room(text) to authenticated;
