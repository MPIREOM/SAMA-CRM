-- ============================================================================
-- 0023 — Count visits that open a WhatsApp chat
--
-- The website already records where a visit came from (utm_source,
-- utm_campaign) and the booking it ends in. Guests who ask on WhatsApp instead
-- were not counted; this allows one more kind of event for them. Nothing about
-- the chat or the guest is stored, only that the button was pressed.
--
-- Safe in either order with the app: an older app never sends this kind, and a
-- newer app without the migration only loses these clicks.
-- Reverse:
--   delete from public.bk_web_events where kind = 'whatsapp_click';
--   alter table public.bk_web_events drop constraint bk_web_events_kind_check,
--     add constraint bk_web_events_kind_check check (kind in ('pageview', 'booking_review'));
-- ============================================================================

alter table public.bk_web_events
  drop constraint if exists bk_web_events_kind_check,
  add constraint bk_web_events_kind_check check (kind in ('pageview', 'booking_review', 'whatsapp_click'));
