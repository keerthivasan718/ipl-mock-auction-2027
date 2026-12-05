-- Unsold auction team selections. Apply in Supabase SQL Editor after the main auction schema.
create table if not exists public.auction_unsold_selections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  franchise text not null,
  selected_player_ids jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now()
);

alter table public.auction_unsold_selections enable row level security;
revoke all on public.auction_unsold_selections from anon, authenticated;
grant select on public.auction_unsold_selections to authenticated;

drop policy if exists "Host can read unsold selections" on public.auction_unsold_selections;
create policy "Host can read unsold selections"
on public.auction_unsold_selections for select to authenticated
using (exists (
  select 1 from public.auction_profiles p
  where p.user_id = auth.uid() and p.role = 'host'
));

create or replace function public.submit_unsold_selection(p_player_ids jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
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
    from public.auction_profiles where user_id = v_uid;
  if v_role not in ('owner', 'host') then
    raise exception 'Only a franchise owner or Host participant can submit selections';
  end if;
  if v_role = 'owner' and v_franchise is null then
    raise exception 'Franchise owner must claim a team before submitting selections';
  end if;
  if v_role = 'host' and v_franchise is null then
    v_franchise := 'HOST';
  end if;
  if jsonb_typeof(p_player_ids) <> 'array' then
    raise exception 'Selections must be a JSON array';
  end if;
  select count(*) into v_count from jsonb_array_elements(p_player_ids);
  if v_count > 10 then raise exception 'Select no more than 10 players'; end if;
  if (select count(distinct value) from jsonb_array_elements(p_player_ids)) <> v_count then
    raise exception 'Duplicate player selections are not allowed';
  end if;
  select state->'unsoldPlayers' into v_unsold
    from public.auction_room_state where room_id = 'main';
  if v_unsold is null then raise exception 'Unsold player list is not available'; end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_player_ids) selected(id)
    where not exists (
      select 1 from jsonb_array_elements(coalesce(v_unsold, '[]'::jsonb)) item
      where item->>'playerId' = selected.id
    )
  ) then raise exception 'Selections may only include players in the unsold list'; end if;

  insert into public.auction_unsold_selections(user_id, franchise, selected_player_ids, submitted_at)
  values (v_uid, v_franchise, p_player_ids, now())
  on conflict (user_id) do update
    set franchise = excluded.franchise,
        selected_player_ids = excluded.selected_player_ids,
        submitted_at = excluded.submitted_at;
  return jsonb_build_object('franchise', v_franchise, 'selected_player_ids', p_player_ids);
end;
$$;

create or replace function public.get_unsold_selections()
returns table(franchise text, selected_player_ids jsonb, submitted_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.auction_profiles where user_id = auth.uid() and role = 'host') then
    raise exception 'Only the Host can view all franchise selections';
  end if;
  return query
    select s.franchise, s.selected_player_ids, s.submitted_at
    from public.auction_unsold_selections s
    order by s.franchise;
end;
$$;

grant execute on function public.submit_unsold_selection(jsonb) to authenticated;
grant execute on function public.get_unsold_selections() to authenticated;

-- Clear selection submissions whenever the Host resets the auction room.
create or replace function public.reset_auction_room()
returns jsonb
language plpgsql
security definer
set search_path = public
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

  delete from public.auction_unsold_selections;

  v_state := jsonb_build_object(
    'teamSetup', '{
      "CSK":{"purse":"54.50","squadSlots":"5","osSlots":"3"},
      "MI":{"purse":"38.15","squadSlots":"11","osSlots":"3"},
      "RCB":{"purse":"20.25","squadSlots":"6","osSlots":"2"},
      "KKR":{"purse":"50.45","squadSlots":"4","osSlots":"1"},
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
    'lotResult', null,
    'unsoldAuctionStarted', false,
    'finalUnsoldAuctionPlayers', '[]'::jsonb
  );

  update public.auction_room_state set state = v_state, updated_at = now() where room_id = 'main';
  return v_state;
end;
$$;

grant execute on function public.reset_auction_room() to authenticated;

-- Host-side finalization: combine all franchise submissions and deduplicate player IDs in the database.
create or replace function public.create_unsold_auction_list()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unsold jsonb;
  v_selected_ids text[];
  v_final_list jsonb;
begin
  if not exists (select 1 from public.auction_profiles where user_id = auth.uid() and role = 'host') then
    raise exception 'Only the Host can create the final unsold auction list';
  end if;

  select state->'unsoldPlayers' into v_unsold
    from public.auction_room_state where room_id = 'main';
  if v_unsold is null then raise exception 'Unsold player list is not available'; end if;

  select coalesce(array_agg(distinct selected_id), array[]::text[])
    into v_selected_ids
  from public.auction_unsold_selections selections
  cross join lateral jsonb_array_elements_text(selections.selected_player_ids) as selected(selected_id);

  select coalesce(jsonb_agg(item order by item_order), '[]'::jsonb)
    into v_final_list
  from jsonb_array_elements(v_unsold) with ordinality as unsold(item, item_order)
  where item->>'playerId' = any(v_selected_ids);

  return v_final_list;
end;
$$;

revoke all on function public.submit_unsold_selection(jsonb) from public, anon;
revoke all on function public.get_unsold_selections() from public, anon;
revoke all on function public.create_unsold_auction_list() from public, anon;
revoke all on function public.reset_auction_room() from public, anon;

grant execute on function public.create_unsold_auction_list() to authenticated;
