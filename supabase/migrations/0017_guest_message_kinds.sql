-- 0017 — two more guest messages: check-in day guide and one-month offer.
--
-- Additive and safe to re-run. Apply AFTER the app version that knows the new
-- kinds is live (an older app marks such rows 'skipped').
--
--   check_in_day   WhatsApp only, on the check-in day at 16:00 Muscat; booked
--                  later that day: 30 minutes after booking. The app never
--                  sends it on another day or after 22:00.
--   return_offer   WhatsApp only, one month after check-out at 11:00 Muscat.
--
-- Both are marketing: the app sends them only with the guest's marketing
-- consent and to Oman / GCC numbers. Upcoming bookings get the new rows too;
-- stays that already began or ended do not.

alter table public.bk_scheduled_messages drop constraint if exists bk_scheduled_messages_kind_check;
alter table public.bk_scheduled_messages add constraint bk_scheduled_messages_kind_check
  check (kind in ('confirmation','pre_arrival','check_in_day','post_stay','return_offer'));

create or replace function public.bk_send_at(p_kind text, p_check_in date, p_check_out date)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare
  m jsonb := coalesce(public.bk_setting('messaging'), '{}'::jsonb);
  v_days int; v_time text; v_at timestamptz;
begin
  if p_kind = 'confirmation' then return now(); end if;
  if p_kind = 'pre_arrival' then
    v_days := coalesce((m->>'pre_arrival_days_before')::int, 3);
    v_time := coalesce(m->>'pre_arrival_time', '10:00');
    v_at := ((p_check_in - v_days)::text || ' ' || v_time)::timestamp at time zone 'Asia/Muscat';
    -- Booked inside the window → send shortly after confirmation instead of never.
    if v_at < now() then v_at := now() + interval '3 minutes'; end if;
    return v_at;
  end if;
  if p_kind = 'check_in_day' then
    v_time := coalesce(m->>'check_in_day_time', '16:00');
    v_at := (p_check_in::text || ' ' || v_time)::timestamp at time zone 'Asia/Muscat';
    if v_at < now() then v_at := now() + interval '30 minutes'; end if;
    return v_at;
  end if;
  if p_kind = 'post_stay' then
    v_days := coalesce((m->>'post_stay_days_after')::int, 1);
    v_time := coalesce(m->>'post_stay_time', '11:00');
    return ((p_check_out + v_days)::text || ' ' || v_time)::timestamp at time zone 'Asia/Muscat';
  end if;
  if p_kind = 'return_offer' then
    v_time := coalesce(m->>'return_offer_time', '11:00');
    return ((p_check_out + interval '1 month')::date::text || ' ' || v_time)::timestamp at time zone 'Asia/Muscat';
  end if;
  raise exception 'unknown_kind %', p_kind;
end $$;

-- Ensure the eight scheduled rows exist for a booking (idempotent).
create or replace function public.bk_schedule_booking_messages(p_booking_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b record; k text; c text;
begin
  select * into b from public.bk_bookings where id = p_booking_id;
  if not found then return; end if;
  foreach k in array array['confirmation','pre_arrival','check_in_day','post_stay','return_offer'] loop
    foreach c in array array['email','whatsapp'] loop
      continue when c = 'email' and k in ('check_in_day','return_offer');
      insert into public.bk_scheduled_messages (booking_id, channel, kind, send_at, status)
      values (p_booking_id, c, k, public.bk_send_at(k, b.check_in, b.check_out),
              case when c = 'email' and (b.guest_email is null or b.guest_email = '') then 'skipped' else 'pending' end)
      on conflict (booking_id, channel, kind) do nothing;
    end loop;
  end loop;
end $$;

-- Moving a booking's dates moves every message that has not gone out yet.
create or replace function public.bk_mirror_booking()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_crm_type text; v_status text; v_source text;
begin
  select crm_value into v_crm_type from public.bk_room_types where id = new.room_type_id;
  v_status := case new.status
                when 'cancelled' then 'Cancelled'
                when 'no_show' then 'Cancelled'
                when 'checked_out' then 'Completed'
                else 'Confirmed' end;
  v_source := case when new.source = 'website' then 'Website'
                   when new.source = 'ota' then 'OTA'
                   else 'Offline' end;

  insert into public.bookings (id, ref, contact_id, guest, phone, check_in, check_out, room_type, source, status, created_at)
  values (new.id, new.ref, new.contact_id, new.guest_name, new.guest_phone, new.check_in, new.check_out,
          v_crm_type, v_source, v_status, new.created_at)
  on conflict (id) do update
    set ref = excluded.ref, contact_id = excluded.contact_id, guest = excluded.guest, phone = excluded.phone,
        check_in = excluded.check_in, check_out = excluded.check_out, room_type = excluded.room_type,
        source = excluded.source, status = excluded.status;

  if tg_op = 'UPDATE' then
    if new.status in ('cancelled','no_show') and old.status not in ('cancelled','no_show') then
      update public.bk_scheduled_messages
         set status = 'cancelled'
       where booking_id = new.id and status in ('pending','failed');
      update public.bk_booking_addons
         set status = 'cancelled'
       where booking_id = new.id and status in ('requested','confirmed');
    end if;
    if (new.check_in <> old.check_in or new.check_out <> old.check_out)
       and new.status not in ('cancelled','no_show') then
      update public.bk_scheduled_messages s
         set send_at = public.bk_send_at(s.kind, new.check_in, new.check_out)
       where s.booking_id = new.id and s.kind <> 'confirmation' and s.status = 'pending';
    end if;
  end if;
  return new;
end $$;

-- Upcoming bookings get the two new rows (existing rows are left alone).
do $$
declare r record;
begin
  for r in
    select id from public.bk_bookings
     where status not in ('cancelled','no_show','checked_out')
       and check_in >= (now() at time zone 'Asia/Muscat')::date
  loop
    perform public.bk_schedule_booking_messages(r.id);
  end loop;
end $$;
