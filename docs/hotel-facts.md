# Sama Hotel — facts used by the booking platform

Source: `Hotel Information 2.xlsx` (owner's Website folder), Sama brand guideline, kickoff prompt.
Anything marked *placeholder* is editable in `/settings`, `/rooms` or `/rates` and should be
reviewed by the owner before launch.

## Property
- Name: **Sama Hotel** (Arabic: **فندق سما**). Legal entity: Riyadha Al Jabal Al Akhdar Trading Co. L.L.C (Sama Hotels), PO Box 20, PC 621, Jabal Akhdar, Sultanate of Oman.
- Location: Saih Qatanah, Jabal Al Akhdar (الجبل الأخضر), Ad Dakhiliyah, Oman — ~2,000–2,500 m altitude, about 2 hours' drive from Muscat.
- Google Maps: https://maps.app.goo.gl/YC7RXydtYz61cFZj9
- 3-star mountain resort, **50 units** on the booking platform (incl. 14 chalets), canyon/mountain views, sunrise & sunset sides.
- Facilities: Sama Restaurant (multi-cuisine, 06:00–22:00, 60 seats), **The Peak** speciality coffee shop (07:00–22:00), lounge & pergola seating, outdoor swimming pool on the cliff edge (no jacuzzi anywhere on the property), children's park, Sama Tower, fitness centre, Diana Point, free Wi-Fi, laundry, room service (12 h), banquet hall.
- Family services: babysitter on request (free), children's playground (free), children's pool (common). **APEX Zipline** (inside the hotel): top speed 80 km/h (owner, Dec 24, 2026), booked at www.apexzipline.com. The room add-on (OMR 5) is switched off; while it is off the site sends guests to APEX (owner, Dec 24, 2026).
- Meals (owner, 2026-12-24): breakfast OMR 5 (7–10 AM), lunch OMR 7 (12:30–3 PM, owner 26 Dec), dinner OMR 7 (7–10 PM), **per room, per night, before taxes**. The room price does not include breakfast. Guests add them on the review step (`bk_addons`, kind `meal`, migration 0018). Kids menu and packed meals available.

## Room types (6) — canonical values match the CRM `ROOM_TYPES`
| slug | CRM value | EN name | AR name | size | bed | capacity | units* | base OMR* |
|---|---|---|---|---|---|---|---|---|
| chalet | Chalet | Chalet | شاليه | — | King | 2 adults + 2 children (owner, 2027-01-02) | 14 | 65 |
| deluxe-mountain-view | Deluxe Room Mountain View | Deluxe Room — Mountain & Sunset View | غرفة ديلوكس بإطلالة على الجبل | 27 m² | Twin or king (guest's choice) | 2 + 1 | 14 | 55 |
| deluxe-city-view | Deluxe Room City View | Deluxe Room — City & Sunrise View | غرفة ديلوكس بإطلالة على المدينة | 27 m² | Twin or king (guest's choice) | 2 + 1 | 14 | 50 |
| family-deluxe | Family Deluxe | Family Deluxe Room | غرفة عائلية ديلوكس | 27 m² | King | 2 + 2 | 4 | 70 |
| sama-suite-city-view | Sama Suite City View | Sama Suite — City View | جناح سما بإطلالة على المدينة | 29 m² | King | 2 + 1 | 2 | 85 |
| sama-suite-mountain-view | Sama Suite Mountain View | Sama Suite — Mountain View | جناح سما بإطلالة على الجبل | 29 m² | Twin | 2 + 1 | 2 | 95 |

\* Family Deluxe (4) and both Sama Suites (2 + 2) are the owner's confirmed counts (12 Nov, migration 0015); the Chalet and Deluxe counts (14/14/14) and all rates are still **placeholders** — fix them in `/rooms` and `/rates`. The Sama Suites have no jacuzzi.

Rooms for sale online: each room type has an optional **online limit** (`bk_room_types.online_limit`, `/rooms` → room type card → *For sale online*) — the most rooms the website may book per night. Empty = every free room; staff bookings are never limited.

Bed layouts: the two Deluxe types offer **twin beds or a king bed** (`bk_room_types.bed_options`, migration 0013). The guest picks one when booking; staff assign a room with that layout, so each physical Deluxe room's layout should be recorded on `/rooms` (Rooms tab → Edit → Beds). Other types have one fixed layout (the *bed* column).

## Policies (defaults in `bk_settings`)
- Check-in 14:00, check-out 11:00 (set by the owner on 2026-12-23; was 12:00).
- Cancellation: free up to **48 hours** before arrival for individual bookings (groups: 24 days). Later cancellations / no-shows: first night charged (placeholder policy text — edit in Settings).
- Extra bed OMR 10 per bed, per night before taxes, up to 2 per room, chosen in the booking form (add-on `extra-bed`). Infants free; children 8 and above chargeable (placeholder — children currently priced as included up to the room's max_children).
- The chalets are on the ground floor, with no direct view of the canyon (owner, 2026-12-27).
- No pets. Smoking on the balconies only, never inside the rooms; every room has a balcony, chalets included (owner, 2026-12-24).
- Payment: **at the hotel** (cash or card). No online payment.
- Taxes, one "Taxes and fees" line on the website that opens the exact ones, separate lines in emails: tourism fee 4 %, municipality fee 5 %, service charge 8 %, VAT 5 % (VAT applied on room + fees). Each toggleable.
- Weekend nights: Thursday & Friday (+20 % seed rate plan).
- Currency OMR, 3 decimals (baisa); the final price of a booking is rounded to a whole rial (owner, Dec 25, 2026).

## Contacts
- Phone: +968 22507681 (also 82/83/84). Reservations mobile/WhatsApp: +968 99475688. Sales: +968 98524012.
- reservations@samahotel.net · operations@samahotel.net · accounts@samahotel.net
- Website domain: www.samahotel.net (the booking site lives there since 3 Nov 2026; samahotel.net redirects to it).

## Brand (Sama brand guideline)
- Sama Gold #C5A04F · Pomegranate Maroon #3B171B · Maroon #841424 · Al-Jabal Green #098E4B · Stone Brown #B28855 · Deep Blue Sky #327DD8 · Grey #999999 · White.
- Fonts: Nunito Sans (EN primary), Hacen Liner (AR primary — not web-available), Tajawal (secondary, used on web).
- Logo: pomegranate flower mark. Files in `Brand Guideline/` (Logo.png, white color.png).

## Pre-arrival guide content
1. 4WD mandatory — the police checkpoint at Birkat Al Mouz does not allow 2WD cars up. Guests without 4WD can park at the checkpoint and arrange a transfer with the hotel in advance.
2. Warm layers — 10–15 °C cooler than Muscat; cold evenings in winter.
3. Fuel up in Nizwa / Birkat Al Mouz before the climb; there is also a petrol station on top of the mountain, near the hotel (owner, 2026-12-24). The drive up from the checkpoint takes about 30 minutes.
4. Directions link; check-in from 14:00; late arrival → reply to the message.
5. WhatsApp/phone; pomegranate & rose season activities; The Peak coffee shop.

## Post-stay
Thank-you, Google review link, optional TripAdvisor, returning-guest code **SAMA10** (10 % off direct bookings, valid 12 months).
