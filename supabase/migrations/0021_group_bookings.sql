-- 0021 — several rooms in one booking
--
-- Additive only: two empty columns, one index and two new functions. The site
-- running before this migration keeps working after it, and nothing existing
-- changes: bk_create_booking, bk_cancel_booking and bk_quote are called, not edited.
--
-- Every room stays a booking of its own (its own dates, room number, price,
-- check-in and status), so the calendar, the availability count, the channel
-- counts and the reports go on counting rooms as before. What ties the rooms
-- together is group_id (the id of the first room) and group_no (1, 2, 3 …).
-- A booking of one room has neither.
--
-- Eight messages are scheduled per room, as for any booking; the dispatcher
-- sends each of them once per group (src/lib/booking-engine/groups.ts).
--
-- Reverse (bookings stay; they only lose the link between their rooms):
--   drop function if exists public.bk_cancel_group(uuid, text, uuid);
--   drop function if exists public.bk_create_group_booking(jsonb);
--   drop index if exists public.idx_bk_bookings_group;
--   alter table public.bk_bookings drop column if exists group_no, drop column if exists group_id;

alter table public.bk_bookings
  add column if not exists group_id uuid,  -- id of the first room; no foreign key, so the API's relations stay as they are
  add column if not exists group_no int;

create index if not exists idx_bk_bookings_group on public.bk_bookings(group_id, group_no) where group_id is not null;

-- p: as bk_create_booking (check_in, check_out, guest_name, guest_phone, guest_email,
--    preferred_lang, special_requests, promo_code, source, …) without the room, plus
--    rooms: [{ room_type_id, adults, children, bed_preference, addons }], two or more.
-- All rooms are booked or none: any refusal (sold_out, min_stay, capacity_exceeded …)
-- undoes the whole call. Returns { group_id, ref, contact_id, total_omr, bookings }.
create or replace function public.bk_create_group_booking(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_rooms jsonb := p->'rooms';
  v_shared jsonb := p - 'rooms' - 'room_id' - 'room_type_id' - 'adults' - 'children' - 'bed_preference' - 'addons';
  v_max int := coalesce((public.bk_setting('booking')->>'max_rooms')::int, 5);
  v_count int;
  v_key int;
  v_no int := 0;
  v_room jsonb;
  v_booking jsonb;
  v_id uuid;
  v_group uuid;
begin
  if v_rooms is null or jsonb_typeof(v_rooms) <> 'array' or jsonb_array_length(v_rooms) < 2 then
    raise exception 'rooms_required' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_rooms);
  if v_count > v_max then raise exception 'too_many_rooms' using errcode = '22023'; end if;

  -- The locks bk_create_booking takes, all of them first and always in the same
  -- order, so two groups that want the same room types wait for each other
  -- instead of blocking each other.
  for v_key in
    select distinct hashtext(((e->>'room_type_id')::uuid)::text) as k from jsonb_array_elements(v_rooms) e order by k
  loop
    perform pg_advisory_xact_lock(v_key);
  end loop;

  for v_room in select e from jsonb_array_elements(v_rooms) with ordinality as t(e, i) order by i loop
    v_no := v_no + 1;
    -- Same checks and same price as a room booked alone. A room saved here is
    -- already off the count when the next one is checked.
    v_booking := public.bk_create_booking(v_shared || jsonb_build_object(
      'room_type_id', v_room->>'room_type_id',
      'adults', coalesce(v_room->'adults', '2'::jsonb),
      'children', coalesce(v_room->'children', '0'::jsonb),
      'bed_preference', v_room->>'bed_preference',
      'addons', v_room->'addons'));
    v_id := (v_booking->>'id')::uuid;
    v_group := coalesce(v_group, v_id);
    update public.bk_bookings set group_id = v_group, group_no = v_no where id = v_id;
  end loop;

  return (
    select jsonb_build_object(
      'group_id', v_group,
      'ref', (select f.ref from public.bk_bookings f where f.id = v_group),
      'contact_id', (select f.contact_id from public.bk_bookings f where f.id = v_group),
      'total_omr', sum(b.total_omr),
      'bookings', jsonb_agg(to_jsonb(b) order by b.group_no))
    from public.bk_bookings b where b.group_id = v_group);
end $$;

revoke all on function public.bk_create_group_booking(jsonb) from public, anon, authenticated;
grant execute on function public.bk_create_group_booking(jsonb) to service_role;

-- Cancels every room of a group that has not been checked in, cancelled or
-- closed yet, in one go. They share one cancelled_at, which is how the
-- cancellation email knows that they belong together.
create or replace function public.bk_cancel_group(p_group_id uuid, p_reason text default null, p_actor uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_id uuid;
begin
  if p_group_id is null then raise exception 'booking_not_found' using errcode = '22023'; end if;
  select array_agg(x.id order by x.group_no) into v_ids
    from (select b.id, b.group_no from public.bk_bookings b
           where b.group_id = p_group_id and b.status in ('pending','confirmed')
           order by b.group_no for update) x;
  if v_ids is null then raise exception 'not_cancellable' using errcode = '22023'; end if;
  foreach v_id in array v_ids loop
    perform public.bk_cancel_booking(v_id, p_reason, p_actor);
  end loop;
  return (select jsonb_agg(to_jsonb(b) order by b.group_no) from public.bk_bookings b where b.id = any (v_ids));
end $$;

revoke all on function public.bk_cancel_group(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.bk_cancel_group(uuid, text, uuid) to service_role;
