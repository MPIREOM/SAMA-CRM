-- 0025 — the front-desk upload goes by guests who have checked out
--
-- That system can export a guest only once they have checked out, so
-- bk_save_guest_stays now takes stays that ended today or in the 7 days before
-- (0022 took arrivals of the day). A thank-you is queued only while its time is
-- still ahead: nobody is thanked late. No check-in day guide: they have left.
--
-- Two functions replaced, no table or column touched.
-- Reverse: run the same two functions from 0022_guest_stays.sql again.

create or replace function public.bk_guest_stay_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_moved boolean := false;
begin
  if new.removed_at is not null or new.phone is null then
    update public.bk_scheduled_messages set status = 'cancelled', updated_at = now()
     where stay_id = new.id and status in ('pending','failed');
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_moved := new.check_in <> old.check_in or new.check_out <> old.check_out;
    if v_moved then
      -- A new check-out moves the message; if its time is over by then, it is dropped.
      update public.bk_scheduled_messages s
         set send_at = public.bk_send_at(s.kind, new.check_in, new.check_out),
             status = case when public.bk_send_at(s.kind, new.check_in, new.check_out) > now() then 'pending' else 'cancelled' end,
             last_error = case when public.bk_send_at(s.kind, new.check_in, new.check_out) > now() then s.last_error else 'too_late' end,
             updated_at = now()
       where s.stay_id = new.id and s.status = 'pending';
    end if;
    if old.phone is null or v_moved then
      update public.bk_scheduled_messages s
         set status = 'pending', send_at = public.bk_send_at(s.kind, new.check_in, new.check_out), last_error = null, updated_at = now()
       where s.stay_id = new.id and s.status = 'cancelled' and (old.phone is null or s.last_error = 'too_late')
         and public.bk_send_at(s.kind, new.check_in, new.check_out) > now();
    end if;
  end if;
  insert into public.bk_scheduled_messages (stay_id, channel, kind, send_at, status)
  select new.id, 'whatsapp', k, public.bk_send_at(k, new.check_in, new.check_out), 'pending'
    from unnest(array['post_stay','return_offer']) k
   where public.bk_send_at(k, new.check_in, new.check_out) > now()
  on conflict (stay_id, channel, kind) do nothing;
  return new;
end $$;

-- p_guests: [{ stay_key, guest_name, phone?, phone_by_desk?, file_phone?, nationality?, preferred_lang, room_number?, company?, check_in, check_out }]
--   every one must have checked out today or in the 7 days before (Muscat; LEFT_DAYS in guest-upload/plan.ts); a guest already saved is brought up to date.
-- p_departures: as in 0022; the site no longer sends it.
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
    if (g->>'check_out')::date between v_today - 7 and v_today is not true then raise exception 'not_left' using errcode = '22023'; end if;
    v_new := null;
    insert into public.bk_guest_stays as s (stay_key, guest_name, phone, phone_by_desk, file_phone, nationality, preferred_lang, room_number, company, check_in, check_out, created_by)
    values (g->>'stay_key', trim(g->>'guest_name'), nullif(g->>'phone',''), coalesce((g->>'phone_by_desk')::boolean, false), nullif(g->>'file_phone',''),
            nullif(g->>'nationality',''), case when g->>'preferred_lang' = 'ar' then 'ar' else 'en' end, nullif(g->>'room_number',''), nullif(g->>'company',''),
            (g->>'check_in')::date, (g->>'check_out')::date, p_actor)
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

revoke all on function public.bk_guest_stay_after() from public, anon, authenticated;
revoke all on function public.bk_save_guest_stays(jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.bk_save_guest_stays(jsonb, jsonb, uuid) to service_role;
