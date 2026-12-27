-- ============================================================================
-- SAMA — Migration 0029 — Extra bed as a booking add-on (owner, 27 Dec 2026)
-- Any room type, one per room, OMR 10 per night before taxes (the price the
-- site already gave "on request", booking.extra_bed_omr). No change to bk_quote
-- or to the tables: per_night already multiplies by the nights, and one booking
-- row is one room.
-- Apply AFTER the app that knows the slug is deployed: an active row shows on
-- the booking page and in the WhatsApp assistant at once.
-- Undo: update public.bk_addons set is_active = false where slug = 'extra-bed';
-- then put back the two Family Deluxe texts (old wording below).
-- ============================================================================

insert into public.bk_addons (slug, kind, name_en, name_ar, tagline_en, tagline_ar, description_en, description_ar, price_omr, unit, max_quantity, taxable, requires_note, image, details, sort_order)
select 'extra-bed', 'other', 'Extra bed', 'سرير إضافي',
   'One more bed in your room for the whole stay', 'سرير إضافي واحد في غرفتكم طوال الإقامة',
   'One extra bed in the room, for every night of the stay. The number of guests a room takes stays the same.',
   'سرير إضافي واحد في الغرفة لكل ليلة من الإقامة. ويبقى عدد النزلاء المسموح به في الغرفة كما هو.',
   coalesce((public.bk_setting('booking')->>'extra_bed_omr')::numeric, 10), 'per_night', 1, true, false, null, '{}', 5
on conflict (slug) do nothing;

-- Family Deluxe said "on request (OMR 10 per night)"; the price now has one place.
-- Old: '1 king bed + extra bed on request' / 'سرير كينغ + سرير إضافي عند الطلب'
--      ' Extra beds available on request (OMR 10 per night).' / ' تتوفر أسرّة إضافية عند الطلب (10 ر.ع لليلة).'
update public.bk_room_types
   set bed_config_en = '1 king bed, and you can add an extra bed',
       bed_config_ar = 'سرير كينغ، ويمكنكم إضافة سرير',
       description_en = replace(description_en, 'Extra beds available on request (OMR 10 per night).', 'You can add an extra bed when you book.'),
       description_ar = replace(description_ar, 'تتوفر أسرّة إضافية عند الطلب (10 ر.ع لليلة).', 'يمكنكم إضافة سرير عند الحجز.')
 where slug = 'family-deluxe' and bed_config_en = '1 king bed + extra bed on request';
