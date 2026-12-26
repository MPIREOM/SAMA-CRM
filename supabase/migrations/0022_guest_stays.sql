-- 0022 — guests copied from the hotel's front-desk system ("Upload guests")
--
-- The desk uploads that system's report once a day; the guests arriving that
-- day are kept here. They are NOT bookings: this table is never counted as a
-- sold room, so free rooms, prices, the calendar and the reports stay as they
-- are. Their WhatsApp messages use the normal queue (bk_scheduled_messages),
-- through a new column stay_id beside booking_id.
--
-- Additive: one table, two trigger functions, one function, one column and a
-- relaxed NOT NULL. The site running before this migration keeps working.
--
-- Reverse (after the app no longer uses it):
--   delete from public.bk_scheduled_messages where stay_id is not null;
--   alter table public.bk_scheduled_messages drop constraint bk_scheduled_messages_one_owner,
--     drop constraint bk_scheduled_messages_stay_key, drop column stay_id, alter column booking_id set not null;
--   drop function public.bk_save_guest_stays(jsonb, jsonb, uuid);
--   drop table public.bk_guest_stays;
--   drop function public.bk_guest_stay_before();
--   drop function public.bk_guest_stay_after();

create table if not exists public.bk_guest_stays (
  id             uuid primary key default gen_random_uuid(),
  -- One stay in the other system: its own number, or the name when it has none. Uploading a file twice finds the same row.
  stay_key       text not null unique check (stay_key <> ''),
  guest_name     text not null check (trim(guest_name) <> ''),
  -- The guest's own number; null when there is none. A tour company's number is never put here.
  phone          text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  phone_by_desk  boolean not null default false,   -- typed on the staff site: a later upload does not undo it
  file_phone     text,                             -- the number in the report, also when it is a company's
  nationality    text,
  preferred_lang text not null default 'en' check (preferred_lang in ('en','ar')),
  room_number    text,
  company        text,
  check_in       date not null,
  check_out      date not null check (check_out >= check_in),
  contact_id     uuid references public.contacts(id) on delete set null,
  removed_at     timestamptz,                      -- taken off by the desk; a later upload does not bring it back
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_bk_guest_stays_out on public.bk_guest_stays(check_out);
create index if not exists idx_bk_guest_stays_phone on public.bk_guest_stays(phone) where phone is not null;
create index if not exists idx_bk_guest_stays_file_phone on public.bk_guest_stays(file_phone) where file_phone is not null;

-- Read and written by the server only (service role); no policy means no other access.
alter table public.bk_guest_stays enable row level security;
revoke all on table public.bk_guest_stays from public, anon, authenticated;
grant all on table public.bk_guest_stays to service_role;

-- A queued message belongs to a booking or to one of these stays.
alter table public.bk_scheduled_messages
  add column if not exists stay_id uuid references public.bk_guest_stays(id) on delete cascade;
alter table public.bk_scheduled_messages alter column booking_id drop not null;
alter table public.bk_scheduled_messages drop constraint if exists bk_scheduled_messages_one_owner;
alter table public.bk_scheduled_messages add constraint bk_scheduled_messages_one_owner check (num_nonnulls(booking_id, stay_id) = 1);
alter table public.bk_scheduled_messages drop constraint if exists bk_scheduled_messages_stay_key;
alter table public.bk_scheduled_messages add constraint bk_scheduled_messages_stay_key unique (stay_id, channel, kind);

-- Keep the guest as a contact. An existing contact keeps its name, language
-- and marketing answer; a new one starts without marketing consent.
create or replace function public.bk_guest_stay_before()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.phone is null then
    new.contact_id := null;
  elsif new.removed_at is null and (tg_op = 'INSERT' or new.phone is distinct from old.phone or new.contact_id is null) then
    insert into public.contacts (name, phone, lang, nationality, consent, tags)
    values (new.guest_name, new.phone, new.preferred_lang, new.nationality, false, array['front_desk'])
    on conflict (phone) do update set nationality = coalesce(public.contacts.nationality, excluded.nationality)
    returning id into new.contact_id;
  end if;
  if new.contact_id is not null and new.removed_at is null then
    update public.contacts set last_stay = greatest(last_stay, new.check_out) where id = new.contact_id;
  end if;
  return new;
end $$;

-- Queue, move or cancel the messages. They arrive the day they are uploaded, so
-- there is no arrival guide; the hotel's confirmation is for its own bookings.
-- The check-in day guide and the one-month offer wait in the queue like
-- everyone's and go out only to a guest who said yes to offers.
create or replace function public.bk_guest_stay_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.removed_at is not null or new.phone is null then
    update public.bk_scheduled_messages set status = 'cancelled', updated_at = now()
     where stay_id = new.id and status in ('pending','failed');
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.check_in <> old.check_in or new.check_out <> old.check_out then
      update public.bk_scheduled_messages s
         set send_at = public.bk_send_at(s.kind, new.check_in, new.check_out), updated_at = now()
       where s.stay_id = new.id and s.status = 'pending';
    end if;
    if old.phone is null then
      update public.bk_scheduled_messages s
         set status = 'pending', send_at = public.bk_send_at(s.kind, new.check_in, new.check_out), updated_at = now()
       where s.stay_id = new.id and s.status = 'cancelled' and new.check_out >= public.bk_muscat_today();
    end if;
  end if;
  if new.check_out >= public.bk_muscat_today() then
    insert into public.bk_scheduled_messages (stay_id, channel, kind, send_at, status)
    select new.id, 'whatsapp', k, public.bk_send_at(k, new.check_in, new.check_out), 'pending'
      from unnest(array['check_in_day','post_stay','return_offer']) k
     where k <> 'check_in_day' or new.check_in = public.bk_muscat_today()
    on conflict (stay_id, channel, kind) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists trg_bk_guest_stays_before on public.bk_guest_stays;
create trigger trg_bk_guest_stays_before before insert or update on public.bk_guest_stays
  for each row execute function public.bk_guest_stay_before();
drop trigger if exists trg_bk_guest_stays_after on public.bk_guest_stays;
create trigger trg_bk_guest_stays_after after insert or update on public.bk_guest_stays
  for each row execute function public.bk_guest_stay_after();

-- p_guests: [{ stay_key, guest_name, phone?, phone_by_desk?, file_phone?, nationality?, preferred_lang, room_number?, company?, check_in, check_out }]
--   every one must arrive today (Muscat); a guest already saved is brought up to date.
-- p_departures: [{ stay_key, check_out }] — new departure dates of guests saved on an earlier day; unknown keys are ignored.
-- All or nothing. Returns { added, updated, moved }.
create or replace function public.bk_save_guest_stays(p_guests jsonb, p_departures jsonb default '[]'::jsonb, p_actor uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb;
  v_today date := public.bk_muscat_today();
  v_added int := 0; v_updated int := 0; v_moved int := 0;
  v_new boolean;
begin
  for g in select value from jsonb_array_elements(coalesce(p_guests, '[]'::jsonb)) order by value->>'stay_key' loop
    if (g->>'check_in')::date is distinct from v_today then raise exception 'not_today' using errcode = '22023'; end if;
    v_new := null;
    insert into public.bk_guest_stays as s (stay_key, guest_name, phone, phone_by_desk, file_phone, nationality, preferred_lang, room_number, company, check_in, check_out, created_by)
    values (g->>'stay_key', trim(g->>'guest_name'), nullif(g->>'phone',''), coalesce((g->>'phone_by_desk')::boolean, false), nullif(g->>'file_phone',''),
            nullif(g->>'nationality',''), case when g->>'preferred_lang' = 'ar' then 'ar' else 'en' end, nullif(g->>'room_number',''), nullif(g->>'company',''),
            v_today, (g->>'check_out')::date, p_actor)
    on conflict (stay_key) do update set
      guest_name = excluded.guest_name,
      phone = case when excluded.phone_by_desk then excluded.phone when s.phone_by_desk then s.phone else coalesce(excluded.phone, s.phone) end,
      phone_by_desk = s.phone_by_desk or excluded.phone_by_desk,
      file_phone = coalesce(excluded.file_phone, s.file_phone),
      nationality = coalesce(excluded.nationality, s.nationality),
      room_number = coalesce(excluded.room_number, s.room_number),
      company = coalesce(excluded.company, s.company),
      check_out = excluded.check_out
      where s.removed_at is null
        and s.check_in = excluded.check_in
    returning (xmax = 0) into v_new;
    if v_new then v_added := v_added + 1; elsif v_new is not null then v_updated := v_updated + 1; end if;
  end loop;

  update public.bk_guest_stays s set check_out = d.check_out
    from (select distinct on (value->>'stay_key') value->>'stay_key' as stay_key, (value->>'check_out')::date as check_out
            from jsonb_array_elements(coalesce(p_departures, '[]'::jsonb))) d
   where s.stay_key = d.stay_key and s.removed_at is null and s.check_out <> d.check_out and d.check_out >= s.check_in
     and s.check_out >= v_today - 1;
  get diagnostics v_moved = row_count;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'moved', v_moved);
end $$;

revoke all on function public.bk_save_guest_stays(jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.bk_save_guest_stays(jsonb, jsonb, uuid) to service_role;
revoke all on function public.bk_guest_stay_before() from public, anon, authenticated;
revoke all on function public.bk_guest_stay_after() from public, anon, authenticated;
