-- 0020 — bookings that came from a channel (Booking.com, Expedia, …)
--
-- Additive only: three empty columns, one new table and one new function. The site running
-- before this migration keeps working after it, and nothing existing changes.
-- bk_create_booking is left alone on purpose: a channel booking follows other
-- rules (it is already sold, so it is saved even when the hotel is full; the
-- price is the channel's; the phone number is often hidden).
--
-- Reverse:
--   drop function if exists public.bk_create_channel_booking(jsonb);
--   drop table if exists public.bk_channel_nights;
--   alter table public.bk_bookings drop column channel, drop column channel_ref, drop column channel_total_omr;

alter table public.bk_bookings
  add column if not exists channel           text,          -- the channel's name, "Booking.com"
  add column if not exists channel_ref       text,          -- the channel's own booking number
  add column if not exists channel_total_omr numeric(10,3)  -- what the channel charged for the room, taxes included
    check (channel_total_omr is null or channel_total_omr >= 0);

create index if not exists idx_bk_bookings_channel_ref on public.bk_bookings(channel, channel_ref) where channel_ref is not null;

-- What the desk last typed into a channel for one room type and night. The desk
-- changes channels by hand, so this is how the staff site knows what is out of
-- date there. A missing row or a null means "never typed".
create table if not exists public.bk_channel_nights (
  channel_id    text not null,        -- id in bk_settings.channels.list
  room_type_id  uuid not null references public.bk_room_types(id) on delete cascade,
  night         date not null,
  price_omr     numeric(10,3),
  rooms         int check (rooms is null or rooms >= 0),
  updated_at    timestamptz not null default now(),
  updated_by    uuid,
  primary key (channel_id, room_type_id, night)
);
-- Read and written by the server only (service role); no policy means no other access.
alter table public.bk_channel_nights enable row level security;
revoke all on table public.bk_channel_nights from public, anon, authenticated;
grant all on table public.bk_channel_nights to service_role;

-- p: room_type_id, check_in, check_out, adults, children, guest_name, channel, channel_total_omr,
--    money { nightly, room_subtotal_omr, service_charge_omr, tourism_fee_omr, vat_omr, total_omr },
--    and optionally guest_phone, guest_email, nationality, preferred_lang, channel_ref, status,
--    room_id, special_requests, internal_notes, bed_preference, created_by, channel_id.
-- Returns the booking plus "overbooked": true when no room of the type was free.
create or replace function public.bk_create_channel_booking(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_rt record;
  v_check_in date := (p->>'check_in')::date;
  v_check_out date := (p->>'check_out')::date;
  v_lang text := case when p->>'preferred_lang' = 'ar' then 'ar' else 'en' end;
  v_name text := trim(coalesce(p->>'guest_name',''));
  v_phone text := trim(coalesce(p->>'guest_phone',''));
  v_email text := nullif(trim(coalesce(p->>'guest_email','')), '');
  v_channel text := trim(coalesce(p->>'channel',''));
  v_total numeric := (p->>'channel_total_omr')::numeric;
  v_money jsonb := p->'money';
  v_bed text := nullif(trim(coalesce(p->>'bed_preference','')), '');
  v_room_id uuid := nullif(p->>'room_id','')::uuid;
  v_contact uuid;
  v_avail int;
  v_id uuid;
begin
  if v_name = '' then raise exception 'guest_name_required' using errcode = '22023'; end if;
  if v_channel = '' then raise exception 'channel_required' using errcode = '22023'; end if;
  if v_phone <> '' and v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if v_check_in is null or v_check_out is null or v_check_out <= v_check_in then raise exception 'invalid_dates' using errcode = '22023'; end if;
  if v_total is null or v_total < 0 or v_money is null or (v_money->>'total_omr')::numeric is distinct from v_total then
    raise exception 'channel_total_required' using errcode = '22023';
  end if;

  select * into v_rt from public.bk_room_types where id = (p->>'room_type_id')::uuid;
  if not found then raise exception 'room_type_not_found' using errcode = '22023'; end if;
  if coalesce(array_length(v_rt.bed_options, 1), 0) = 0 then
    v_bed := null;
  elsif v_bed is null then
    v_bed := v_rt.bed_options[1];
  elsif not (v_bed = any (v_rt.bed_options)) then
    raise exception 'invalid_bed_preference' using errcode = '22023';
  end if;

  -- Same lock as bk_create_booking, so a website guest cannot take the room in between.
  perform pg_advisory_xact_lock(hashtext(v_rt.id::text));
  v_avail := public.bk_available_count(v_rt.id, v_check_in, v_check_out);

  if v_room_id is not null then
    if not exists (select 1 from public.bk_rooms where id = v_room_id and room_type_id = v_rt.id and status = 'active') then
      raise exception 'room_invalid' using errcode = '22023';
    end if;
    if exists (select 1 from public.bk_bookings k where k.room_id = v_room_id and k.status not in ('cancelled','no_show')
                 and k.check_in < v_check_out and k.check_out > v_check_in)
       or exists (select 1 from public.bk_inventory_blocks b where b.room_id = v_room_id and b.start_date < v_check_out and b.end_date > v_check_in) then
      raise exception 'room_unavailable' using errcode = 'P0001';
    end if;
  end if;

  -- Contacts are keyed by phone; without one the booking stands on its own.
  if v_phone <> '' then
    v_contact := public.bk_upsert_contact(v_name, v_phone, v_email, v_lang, p->>'nationality');
  end if;

  insert into public.bk_bookings (
    ref, contact_id, guest_name, guest_email, guest_phone, nationality, preferred_lang,
    room_type_id, room_id, check_in, check_out, adults, children, status,
    nightly_rates, room_subtotal_omr, service_charge_omr, tourism_fee_omr, vat_omr, total_omr,
    special_requests, internal_notes, bed_preference, source, created_by,
    channel, channel_ref, channel_total_omr
  ) values (
    public.bk_generate_ref(), v_contact, v_name, v_email, v_phone, nullif(trim(coalesce(p->>'nationality','')),''), v_lang,
    v_rt.id, v_room_id, v_check_in, v_check_out, coalesce((p->>'adults')::int, 2), coalesce((p->>'children')::int, 0),
    coalesce(p->>'status', 'confirmed'),
    coalesce(v_money->'nightly', '[]'::jsonb), (v_money->>'room_subtotal_omr')::numeric, (v_money->>'service_charge_omr')::numeric,
    (v_money->>'tourism_fee_omr')::numeric, (v_money->>'vat_omr')::numeric, v_total,
    nullif(trim(coalesce(p->>'special_requests','')),''), nullif(trim(coalesce(p->>'internal_notes','')),''), v_bed,
    'ota', nullif(p->>'created_by','')::uuid,
    v_channel, nullif(trim(coalesce(p->>'channel_ref','')),''), v_total
  ) returning id into v_id;

  -- The channel took this room off its own count when it sold it, so what the
  -- desk last typed there went down by one as well.
  update public.bk_channel_nights n
     set rooms = n.rooms - 1, updated_at = now()
   where n.channel_id = p->>'channel_id' and n.room_type_id = v_rt.id
     and n.night >= v_check_in and n.night < v_check_out and n.rooms > 0;

  -- No bk_schedule_booking_messages: the channel already confirmed the booking to its guest.
  return (select to_jsonb(b) from public.bk_bookings b where b.id = v_id) || jsonb_build_object('overbooked', v_avail <= 0);
end $$;

revoke all on function public.bk_create_channel_booking(jsonb) from public, anon, authenticated;
grant execute on function public.bk_create_channel_booking(jsonb) to service_role;
