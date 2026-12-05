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
