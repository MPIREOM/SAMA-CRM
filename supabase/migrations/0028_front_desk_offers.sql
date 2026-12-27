-- 0028 — the front desk records a guest's own yes to offers ("Upload guests")
--
-- A guest who told the desk they want offers is ticked on /guest-upload. The
-- yes is kept on the contact with its own source ('front_desk') and time; who
-- recorded it, and what stood there before, is a line in bk_audit_log.
--
-- Additive: one function, no table or column touched. The site running before
-- this migration keeps working.
--
-- Reverse: drop function public.bk_front_desk_offers(text[], boolean, uuid, text);
-- (the answers recorded so far stay on the contacts.)

-- p_yes = true: these numbers' guests said yes. Only guests saved from an upload. Never over a real no
--   (a typed stop, or staff switching it off); a yes the guest gave elsewhere stays as it was recorded;
--   the mark of the old import is replaced, as it is nobody's answer.
-- p_yes = false: a tick made by mistake is taken back: what stood there before returns. Touches the desk's own ticks only.
-- All or nothing. Returns { changed, refused }: refused = guests who opted out.
create or replace function public.bk_front_desk_offers(p_phones text[], p_yes boolean, p_actor uuid default null, p_actor_email text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  c record;
  v_was jsonb;
  v_changed int := 0; v_refused int := 0;
begin
  for c in
    select id, consent, consent_source, consent_at from public.contacts
     where phone = any(p_phones)
       and exists (select 1 from public.bk_guest_stays s where s.phone = contacts.phone and s.removed_at is null)
     order by id for update
  loop
    if p_yes then
      if c.consent is not true and c.consent_source in ('whatsapp_stop','staff_toggle') then v_refused := v_refused + 1; continue; end if;
      if c.consent is true and c.consent_source is distinct from 'import' then continue; end if;
      insert into public.bk_audit_log (actor_user_id, actor_email, action, entity, entity_id, diff)
      values (p_actor, p_actor_email, 'guest_offers.yes', 'contacts', c.id::text,
              jsonb_build_object('was', jsonb_build_object('consent', c.consent, 'consent_source', c.consent_source, 'consent_at', c.consent_at)));
      update public.contacts set consent = true, consent_source = 'front_desk', consent_at = now() where id = c.id;
    else
      if c.consent is not true or c.consent_source is distinct from 'front_desk' then continue; end if;
      select diff->'was' into v_was from public.bk_audit_log
       where entity = 'contacts' and entity_id = c.id::text and action = 'guest_offers.yes' order by created_at desc limit 1;
      update public.contacts
         set consent = coalesce((v_was->>'consent')::boolean, false), consent_source = v_was->>'consent_source', consent_at = (v_was->>'consent_at')::timestamptz
       where id = c.id;
      insert into public.bk_audit_log (actor_user_id, actor_email, action, entity, entity_id, diff)
      values (p_actor, p_actor_email, 'guest_offers.taken_back', 'contacts', c.id::text, jsonb_build_object('now', v_was));
    end if;
    v_changed := v_changed + 1;
  end loop;
  return jsonb_build_object('changed', v_changed, 'refused', v_refused);
end $$;

revoke all on function public.bk_front_desk_offers(text[], boolean, uuid, text) from public, anon, authenticated;
grant execute on function public.bk_front_desk_offers(text[], boolean, uuid, text) to service_role;
