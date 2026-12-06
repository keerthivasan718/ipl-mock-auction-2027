-- Archive completed rooms without deleting their results. Run after
-- late-team-join-and-co-owners.sql.

alter table public.auction_rooms
  add column if not exists archived_at timestamptz;

create or replace function public.reject_archived_auction_room_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room_id text;
  v_archived_at timestamptz;
begin
  if tg_op = 'DELETE' then
    v_room_id := old.room_id;
  else
    v_room_id := new.room_id;
  end if;

  select archived_at into v_archived_at
  from public.auction_rooms
  where room_id = v_room_id
  for share;

  if v_archived_at is not null then
    raise exception 'This auction room is archived and read-only';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.reject_archived_auction_room_write() from public;

drop trigger if exists reject_archived_auction_room_state_write on public.auction_room_state;
create trigger reject_archived_auction_room_state_write
  before insert or update or delete on public.auction_room_state
  for each row execute function public.reject_archived_auction_room_write();

drop trigger if exists reject_archived_auction_member_changes on public.auction_room_members;
create trigger reject_archived_auction_member_changes
  before update or delete on public.auction_room_members
  for each row execute function public.reject_archived_auction_room_write();

drop trigger if exists reject_archived_unsold_selection_changes on public.auction_room_unsold_selections;
create trigger reject_archived_unsold_selection_changes
  before insert or update or delete on public.auction_room_unsold_selections
  for each row execute function public.reject_archived_auction_room_write();

create or replace function public.close_auction_room_for_room(p_room_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.auction_rooms%rowtype;
  v_role text;
  v_state jsonb;
  v_auction_started boolean;
  v_current_index integer;
  v_player_count integer;
  v_archived_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in to archive this auction room'; end if;

  select * into v_room
  from public.auction_rooms
  where room_id = p_room_id
  for update;
  if v_room.room_id is null then raise exception 'Auction room not found'; end if;

  select role into v_role
  from public.auction_room_members
  where room_id = p_room_id and user_id = auth.uid();
  if v_role is distinct from 'host' then raise exception 'Only this auction Host can archive the room'; end if;

  if v_room.archived_at is not null then
    return jsonb_build_object('room_id', p_room_id, 'archived_at', v_room.archived_at, 'already_archived', true);
  end if;

  select state into v_state
  from public.auction_room_state
  where room_id = p_room_id
  for update;
  if v_state is null then raise exception 'Auction room state was not found'; end if;

  v_auction_started := coalesce((v_state->>'auctionStarted')::boolean, false);
  v_current_index := coalesce(nullif(v_state->>'currentPlayerIndex', '')::integer, 0);
  v_player_count := jsonb_array_length(coalesce(v_state->'playerOrderIds', '[]'::jsonb));
  if v_auction_started and v_current_index < v_player_count then
    raise exception 'Finish the auction before archiving this room';
  end if;

  v_archived_at := now();
  update public.auction_rooms
  set archived_at = v_archived_at,
      updated_at = v_archived_at
  where room_id = p_room_id;

  return jsonb_build_object('room_id', p_room_id, 'archived_at', v_archived_at, 'already_archived', false);
end;
$$;
revoke all on function public.close_auction_room_for_room(text) from public;
grant execute on function public.close_auction_room_for_room(text) to authenticated;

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
    'status', case when v_room.archived_at is not null then 'closed' else v_room.status end,
    'archived_at', v_room.archived_at,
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
  select r.room_id, r.join_code, r.room_name, m.role, m.franchise,
         case when r.archived_at is not null then 'closed' else r.status end,
         r.created_at
  from public.auction_rooms r
  join public.auction_room_members m on m.room_id = r.room_id
  where m.user_id = auth.uid()
  order by r.created_at desc;
$$;
revoke all on function public.list_my_auction_rooms() from public;
grant execute on function public.list_my_auction_rooms() to authenticated;

notify pgrst, 'reload schema';
