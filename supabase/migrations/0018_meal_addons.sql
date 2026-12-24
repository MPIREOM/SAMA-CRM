-- ============================================================================
-- SAMA — Migration 0018 — Meals as booking add-ons (owner, 24 Dec 2026)
-- Breakfast OMR 5, lunch OMR 7, dinner OMR 7: per room, per night, before taxes
-- (taxable = true, so service charge / tourism fee / VAT are added on top).
-- One booking is one room, hence max_quantity 1. No change to bk_quote: the
-- per_night unit already multiplies by the nights.
-- Apply AFTER the app that knows the 'meal' kind is deployed: active rows show
-- on the booking page and in the WhatsApp assistant at once.
-- ============================================================================

alter table public.bk_addons drop constraint if exists bk_addons_kind_check;
alter table public.bk_addons add constraint bk_addons_kind_check check (kind in ('activity','transfer','meal','other'));

insert into public.bk_addons (slug, kind, name_en, name_ar, tagline_en, tagline_ar, description_en, description_ar, price_omr, unit, max_quantity, taxable, requires_note, image, details, sort_order)
values
  ('breakfast', 'meal', 'Breakfast', 'الإفطار',
   '7 AM to 10 AM at Sama Restaurant', 'من 7 إلى 10 صباحاً في مطعم سما',
   'Breakfast is served from 7 AM to 10 AM at Sama Restaurant. The price is per room and covers every night of the stay. The room price does not include breakfast.',
   'يُقدَّم الإفطار من 7 إلى 10 صباحاً في مطعم سما. السعر للغرفة ويُحتسب عن كل ليلة من الإقامة. سعر الغرفة لا يشمل الإفطار.',
   5.000, 'per_night', 1, true, false, '/images/hotel/restaurant-view.jpg', '{}', 1),
  ('lunch', 'meal', 'Lunch', 'الغداء',
   '12 PM to 3 PM at Sama Restaurant', 'من 12 ظهراً إلى 3 عصراً في مطعم سما',
   'Lunch is served from 12 PM to 3 PM at Sama Restaurant. The price is per room and covers every night of the stay.',
   'يُقدَّم الغداء من 12 ظهراً إلى 3 عصراً في مطعم سما. السعر للغرفة ويُحتسب عن كل ليلة من الإقامة.',
   7.000, 'per_night', 1, true, false, '/images/hotel/restaurant-new.jpg', '{}', 2),
  ('dinner', 'meal', 'Dinner', 'العشاء',
   '7 PM to 10 PM at Sama Restaurant', 'من 7 إلى 10 مساءً في مطعم سما',
   'Dinner is served from 7 PM to 10 PM at Sama Restaurant. The price is per room and covers every night of the stay.',
   'يُقدَّم العشاء من 7 إلى 10 مساءً في مطعم سما. السعر للغرفة ويُحتسب عن كل ليلة من الإقامة.',
   7.000, 'per_night', 1, true, false, '/images/hotel/restaurant-detail.jpg', '{}', 3)
on conflict (slug) do nothing;
