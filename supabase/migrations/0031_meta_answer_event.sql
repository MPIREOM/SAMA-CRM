-- ============================================================================
-- 0031 — Keep what guests answer when asked about Meta
--
-- The website asks each guest whether Meta (Facebook and Instagram) may learn
-- of the visit. Oman's data protection law wants the hotel to be able to show
-- that consent was given, so the answer is kept as one more kind of visit
-- event: when, on which page, by which (daily, anonymous) visitor. No name.
--
-- 'whatsapp_click' is allowed too, for the unmerged branch claude/ad-results
-- (its 0026 lists fewer kinds: leave that file out when merging it).
--
-- Safe in either order with the app: an older app never sends these kinds, and
-- a newer app without the migration only loses these rows.
-- Reverse:
--   delete from public.bk_web_events where kind in ('meta_yes', 'meta_no', 'whatsapp_click');
--   alter table public.bk_web_events drop constraint bk_web_events_kind_check,
--     add constraint bk_web_events_kind_check check (kind in ('pageview', 'booking_review'));
-- ============================================================================

alter table public.bk_web_events
  drop constraint if exists bk_web_events_kind_check,
  add constraint bk_web_events_kind_check check (kind in ('pageview', 'booking_review', 'whatsapp_click', 'meta_yes', 'meta_no'));
