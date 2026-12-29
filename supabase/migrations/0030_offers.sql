-- ============================================================================
-- SAMA — Migration 0030 — Offers staff set themselves (owner, 29 Dec 2026)
-- "Sometimes i make offers like in holidays book 2 nights for discounted amount"
--
-- One record per offer, in bk_settings under 'offers' ({"list": [...]}, written
-- by the staff page /offers, shape in src/lib/booking-engine/offers.ts). The
-- What's on page, the popup, the booking pages and the price all read it.
--
-- An offer is a set price for a stay of exactly N nights, per room type (owner:
-- "A set price", "Taxes included"): what the guest pays for the room, all taxes
-- and fees in it. The price before taxes is worked back out of it, so the tax
-- lines stay right and the total is exactly the price staff typed.
--
-- An offer counts while it is enabled, on the days it can be booked
-- (book_from … book_until, Muscat) and for stays whose every night is inside
-- stay_from … stay_until. Of several the one that takes off most counts, and an
-- offer never makes a stay dearer.
--
-- One new column (empty on every booking already made) and two new functions;
-- bk_quote keeps its name and arguments and now calls bk_quote_at (body of
-- 0024 plus the offer), bk_create_booking (0024) also saves the offer.
-- With no offers every price comes out exactly as before. Additive: apply this
-- file first, then the app.
--
-- Reverse: switch every offer off on the staff site. The column and functions
-- can stay; the app before this one ignores them.
-- ============================================================================

alter table public.bk_bookings
  add column if not exists offer jsonb; -- the offer as it was booked: id, titles, nights, discount

-- The offer that counts for this room and stay, with what it takes off the room
-- subtotal ("discount"), or null. p_keep: an offer a booking already has goes on
-- counting for that booking after staff switch it off.
create or replace function public.bk_offer_for(
  p_slug text, p_check_in date, p_check_out date, p_subtotal numeric,
  p_booked_on date, p_keep text default null
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_taxes jsonb := coalesce(public.bk_setting('taxes'), '{}'::jsonb);
  v_list jsonb := public.bk_setting('offers')->'list';
  v_nights int := p_check_out - p_check_in;
  v_fees numeric := 0;
  v_vat numeric := 0;
  v_factor numeric;
  v_o jsonb;
  v_cut numeric;
  v_best jsonb;
  v_best_cut numeric := 0;
begin
  if v_list is null or jsonb_typeof(v_list) <> 'array' then return null; end if;

  -- What one rial of room price comes to with taxes and fees: the same rules as bk_quote_at.
  if coalesce((v_taxes->>'service_charge_enabled')::boolean, true) then v_fees := v_fees + coalesce((v_taxes->>'service_charge_pct')::numeric, 8); end if;
  if coalesce((v_taxes->>'tourism_fee_enabled')::boolean, true) then v_fees := v_fees + coalesce((v_taxes->>'tourism_fee_pct')::numeric, 4); end if;
  if coalesce((v_taxes->>'municipality_fee_enabled')::boolean, false) then v_fees := v_fees + coalesce((v_taxes->>'municipality_fee_pct')::numeric, 5); end if;
  if coalesce((v_taxes->>'vat_enabled')::boolean, true) then v_vat := coalesce((v_taxes->>'vat_pct')::numeric, 5); end if;
  v_factor := case when coalesce((v_taxes->>'vat_on_fees')::boolean, true)
                   then (1 + v_fees / 100.0) * (1 + v_vat / 100.0) else 1 + (v_fees + v_vat) / 100.0 end;

  for v_o in select e from jsonb_array_elements(v_list) e loop
    if not coalesce((v_o->>'enabled')::boolean, false) and (p_keep is null or v_o->>'id' is distinct from p_keep) then continue; end if;
    if p_booked_on < (v_o->>'book_from')::date or p_booked_on > (v_o->>'book_until')::date then continue; end if;
    if p_check_in < (v_o->>'stay_from')::date or p_check_out - 1 > (v_o->>'stay_until')::date then continue; end if;

    if v_nights <> (v_o->>'nights')::int or v_o->'prices'->>p_slug is null then continue; end if;
    v_cut := p_subtotal - round((v_o->'prices'->>p_slug)::numeric / v_factor, 3);

    if v_cut > v_best_cut then
      v_best_cut := v_cut;
      v_best := jsonb_build_object(
        'id', v_o->>'id', 'title_en', v_o->>'title_en', 'title_ar', v_o->>'title_ar',
        'nights', (v_o->>'nights')::int, 'with_code', coalesce((v_o->>'with_code')::boolean, false), 'discount', v_cut);
    end if;
  end loop;
  return v_best;
end $$;

revoke all on function public.bk_offer_for(text, date, date, numeric, date, text) from public, anon, authenticated;
grant execute on function public.bk_offer_for(text, date, date, numeric, date, text) to service_role;

-- bk_quote for a booking made on p_booked_on: staff who change a guest's dates
-- later price them with the offer the guest booked with.
create or replace function public.bk_quote_at(
  p_room_type_id uuid, p_check_in date, p_check_out date,
  p_adults int, p_children int, p_promo_code text, p_addons jsonb,
  p_booked_on date, p_keep_offer text default null
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_taxes jsonb := coalesce(public.bk_setting('taxes'), '{}'::jsonb);
  v_promo jsonb := coalesce(public.bk_setting('promo'), '{}'::jsonb);
  v_nightly jsonb;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_discount_pct numeric := 0;
  v_taxable numeric;
  v_service numeric := 0;
  v_tourism numeric := 0;
  v_municipality numeric := 0;
  v_vat numeric := 0;
  v_vat_base numeric;
  v_total numeric;
  v_code jsonb;
  v_promo_valid boolean := false;
  v_promo_used boolean := false;
  v_code_pct numeric := 0;
  v_offer jsonb;
  v_offer_cut numeric := 0;
  v_rt record;
  v_addon_lines jsonb := '[]'::jsonb;
  v_addons_taxable numeric := 0;
  v_addons_untaxed numeric := 0;
  v_item jsonb;
  v_ad record;
  v_qty int;
  v_line numeric;
begin
  select * into v_rt from public.bk_room_types where id = p_room_type_id and is_active;
  if not found then raise exception 'room_type_not_found' using errcode = '22023'; end if;
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    raise exception 'invalid_dates' using errcode = '22023';
  end if;

  v_nightly := public.bk_nightly_rates(p_room_type_id, p_check_in, p_check_out);
  select coalesce(sum((e->>'rate')::numeric), 0) into v_subtotal from jsonb_array_elements(v_nightly) e;
  v_subtotal := round(v_subtotal, 3);

  if p_promo_code is not null and length(trim(p_promo_code)) > 0 then
    select c into v_code from jsonb_array_elements(coalesce(v_promo->'codes','[]'::jsonb)) c
     where upper(c->>'code') = upper(trim(p_promo_code))
       and coalesce((c->>'enabled')::boolean, true)
       and (c->>'valid_until' is null or (c->>'valid_until')::date >= public.bk_muscat_today())
     limit 1;
    if v_code is not null then
      v_promo_valid := true;
      v_code_pct := coalesce((v_code->>'percent')::numeric, 0);
    end if;
  end if;

  -- The offer (0030) and the code: together when the offer allows it, the code
  -- then counts on what the offer leaves; otherwise whichever takes off more.
  v_offer := public.bk_offer_for(v_rt.slug, p_check_in, p_check_out, v_subtotal, coalesce(p_booked_on, public.bk_muscat_today()), p_keep_offer);
  v_offer_cut := coalesce((v_offer->>'discount')::numeric, 0);
  if v_offer is not null and coalesce((v_offer->>'with_code')::boolean, false) then
    v_promo_used := v_promo_valid;
    v_discount := v_offer_cut + case when v_promo_used then round((v_subtotal - v_offer_cut) * v_code_pct / 100.0, 3) else 0 end;
  elsif v_promo_valid and (v_offer is null or round(v_subtotal * v_code_pct / 100.0, 3) > v_offer_cut) then
    v_promo_used := true;
    v_offer := null;
    v_discount := round(v_subtotal * v_code_pct / 100.0, 3);
  else
    v_discount := v_offer_cut;
  end if;
  v_discount_pct := case when v_promo_used then v_code_pct else 0 end;

  -- Add-ons: price always from the catalogue, never from the caller.
  if p_addons is not null and jsonb_typeof(p_addons) = 'array' then
    for v_item in select * from jsonb_array_elements(p_addons) loop
      v_qty := coalesce((v_item->>'quantity')::int, 0);
      if v_qty <= 0 then continue; end if;
      select * into v_ad from public.bk_addons a
       where a.is_active and (a.id::text = v_item->>'addon_id' or a.slug = v_item->>'slug')
       limit 1;
      if not found then raise exception 'addon_not_found' using errcode = '22023'; end if;
      if v_qty > v_ad.max_quantity then raise exception 'addon_quantity' using errcode = '22023'; end if;
      v_line := round(case when v_ad.unit = 'per_night' then v_ad.price_omr * v_qty * (p_check_out - p_check_in)
                           else v_ad.price_omr * v_qty end, 3);
      if v_ad.taxable then v_addons_taxable := v_addons_taxable + v_line; else v_addons_untaxed := v_addons_untaxed + v_line; end if;
      v_addon_lines := v_addon_lines || jsonb_build_object(
        'addon_id', v_ad.id, 'slug', v_ad.slug, 'kind', v_ad.kind,
        'name_en', v_ad.name_en, 'name_ar', v_ad.name_ar,
        'unit', v_ad.unit, 'quantity', v_qty, 'unit_price', v_ad.price_omr,
        'total', v_line, 'taxable', v_ad.taxable, 'note', v_item->>'note');
    end loop;
  end if;

  v_taxable := v_subtotal - v_discount + v_addons_taxable;
  if coalesce((v_taxes->>'service_charge_enabled')::boolean, true) then
    v_service := round(v_taxable * coalesce((v_taxes->>'service_charge_pct')::numeric, 8) / 100.0, 3);
  end if;
  if coalesce((v_taxes->>'tourism_fee_enabled')::boolean, true) then
    v_tourism := round(v_taxable * coalesce((v_taxes->>'tourism_fee_pct')::numeric, 4) / 100.0, 3);
  end if;
  -- On the same base as the tourism fee; off unless the setting switches it on.
  if coalesce((v_taxes->>'municipality_fee_enabled')::boolean, false) then
    v_municipality := round(v_taxable * coalesce((v_taxes->>'municipality_fee_pct')::numeric, 5) / 100.0, 3);
  end if;
  if coalesce((v_taxes->>'vat_enabled')::boolean, true) then
    v_vat_base := case when coalesce((v_taxes->>'vat_on_fees')::boolean, true)
                       then v_taxable + v_service + v_tourism + v_municipality else v_taxable end;
    v_vat := round(v_vat_base * coalesce((v_taxes->>'vat_pct')::numeric, 5) / 100.0, 3);
  end if;
  -- The guest pays a whole rial; the lines above keep their baisa (0019).
  v_total := round(v_taxable + v_service + v_tourism + v_municipality + v_vat + v_addons_untaxed, 0);

  return jsonb_build_object(
    'room_type_id', p_room_type_id,
    'slug', v_rt.slug,
    'check_in', p_check_in, 'check_out', p_check_out,
    'nights', p_check_out - p_check_in,
    'adults', p_adults, 'children', p_children,
    'nightly', v_nightly,
    'room_subtotal', v_subtotal,
    'promo_code', case when v_promo_used then upper(trim(p_promo_code)) else null end,
    'promo_valid', v_promo_valid,
    'promo_applied', v_promo_used,
    'offer', v_offer,
    'discount_pct', v_discount_pct,
    'discount', v_discount,
    'addons', v_addon_lines,
    'addons_total', round(v_addons_taxable + v_addons_untaxed, 3),
    'service_charge', v_service,
    'tourism_fee', v_tourism,
    'municipality_fee', v_municipality,
    'vat', v_vat,
    'total', v_total,
    'taxes', jsonb_build_object(
      'service_charge_pct', coalesce((v_taxes->>'service_charge_pct')::numeric, 8),
      'tourism_fee_pct', coalesce((v_taxes->>'tourism_fee_pct')::numeric, 4),
      'municipality_fee_pct', coalesce((v_taxes->>'municipality_fee_pct')::numeric, 5),
      'vat_pct', coalesce((v_taxes->>'vat_pct')::numeric, 5),
      'service_charge_enabled', coalesce((v_taxes->>'service_charge_enabled')::boolean, true),
      'tourism_fee_enabled', coalesce((v_taxes->>'tourism_fee_enabled')::boolean, true),
      'municipality_fee_enabled', coalesce((v_taxes->>'municipality_fee_enabled')::boolean, false),
      'vat_enabled', coalesce((v_taxes->>'vat_enabled')::boolean, true),
      'vat_on_fees', coalesce((v_taxes->>'vat_on_fees')::boolean, true)
    ),
    'available_count', public.bk_available_count(p_room_type_id, p_check_in, p_check_out),
    'web_available_count', public.bk_web_available_count(p_room_type_id, p_check_in, p_check_out),
    'min_stay', public.bk_min_stay(p_room_type_id, p_check_in),
    'fits_capacity', (coalesce(p_adults,2) <= v_rt.max_adults and coalesce(p_children,0) <= v_rt.max_children)
  );
end $$;

revoke all on function public.bk_quote_at(uuid, date, date, int, int, text, jsonb, date, text) from public, anon, authenticated;
grant execute on function public.bk_quote_at(uuid, date, date, int, int, text, jsonb, date, text) to service_role;

-- Same name, arguments and grants as before: a price for a booking made today.
create or replace function public.bk_quote(
  p_room_type_id uuid, p_check_in date, p_check_out date,
  p_adults int default 2, p_children int default 0, p_promo_code text default null,
  p_addons jsonb default null
) returns jsonb language sql stable security definer set search_path = public as $$
  select public.bk_quote_at(p_room_type_id, p_check_in, p_check_out, p_adults, p_children, p_promo_code, p_addons, public.bk_muscat_today(), null);
$$;

create or replace function public.bk_create_booking(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_rt record;
  v_check_in date := (p->>'check_in')::date;
  v_check_out date := (p->>'check_out')::date;
  v_adults int := coalesce((p->>'adults')::int, 2);
  v_children int := coalesce((p->>'children')::int, 0);
  v_lang text := case when p->>'preferred_lang' = 'ar' then 'ar' else 'en' end;
  v_source text := coalesce(p->>'source', 'website');
  v_phone text := p->>'guest_phone';
  v_email text := nullif(trim(coalesce(p->>'guest_email','')), '');
  v_name text := trim(coalesce(p->>'guest_name',''));
  v_quote jsonb;
  v_avail int;
  v_contact uuid;
  v_ref text;
  v_id uuid;
  v_status text := coalesce(p->>'status', 'confirmed');
  v_room_id uuid := nullif(p->>'room_id','')::uuid;
  v_max_advance int := coalesce((public.bk_setting('booking')->>'max_advance_days')::int, 365);
  v_line jsonb;
  v_bed text := nullif(trim(coalesce(p->>'bed_preference','')), '');
begin
  if v_name = '' then raise exception 'guest_name_required' using errcode = '22023'; end if;
  if v_phone is null or v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if v_check_in is null or v_check_out is null or v_check_out <= v_check_in then raise exception 'invalid_dates' using errcode = '22023'; end if;
  if v_source = 'website' and v_check_in < public.bk_muscat_today() then raise exception 'past_date' using errcode = '22023'; end if;
  if v_check_in > public.bk_muscat_today() + v_max_advance then raise exception 'too_far_ahead' using errcode = '22023'; end if;

  select * into v_rt from public.bk_room_types where id = (p->>'room_type_id')::uuid and is_active;
  if not found then raise exception 'room_type_not_found' using errcode = '22023'; end if;
  if v_source = 'website' and (v_adults > v_rt.max_adults or v_children > v_rt.max_children) then
    raise exception 'capacity_exceeded' using errcode = '22023';
  end if;
  -- Bed layout: only meaningful for types that offer a choice. A missing
  -- choice takes the type's first option; an unknown one is rejected.
  if coalesce(array_length(v_rt.bed_options, 1), 0) > 0 then
    if v_bed is null then
      v_bed := v_rt.bed_options[1];
    elsif not (v_bed = any (v_rt.bed_options)) then
      raise exception 'invalid_bed_preference' using errcode = '22023';
    end if;
  else
    v_bed := null;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_rt.id::text));

  -- Website bookings are also held to the type's online limit (0015).
  v_avail := case when v_source = 'website'
                  then public.bk_web_available_count(v_rt.id, v_check_in, v_check_out)
                  else public.bk_available_count(v_rt.id, v_check_in, v_check_out) end;
  if v_avail <= 0 then raise exception 'sold_out' using errcode = 'P0001'; end if;
  if v_source = 'website' and (v_check_out - v_check_in) < public.bk_min_stay(v_rt.id, v_check_in) then
    raise exception 'min_stay' using errcode = '22023';
  end if;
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

  v_quote := public.bk_quote(v_rt.id, v_check_in, v_check_out, v_adults, v_children, p->>'promo_code', p->'addons');
  v_contact := public.bk_upsert_contact(v_name, v_phone, v_email, v_lang, p->>'nationality');
  v_ref := public.bk_generate_ref();

  insert into public.bk_bookings (
    ref, contact_id, guest_name, guest_email, guest_phone, nationality, preferred_lang,
    room_type_id, room_id, check_in, check_out, adults, children, status,
    nightly_rates, room_subtotal_omr, discount_omr, addons_omr, service_charge_omr, tourism_fee_omr, municipality_fee_omr, vat_omr, total_omr,
    promo_code, special_requests, internal_notes, bed_preference, source, created_by, offer
  ) values (
    v_ref, v_contact, v_name, v_email, v_phone, nullif(trim(coalesce(p->>'nationality','')),''), v_lang,
    v_rt.id, v_room_id, v_check_in, v_check_out, v_adults, v_children, v_status,
    v_quote->'nightly', (v_quote->>'room_subtotal')::numeric, (v_quote->>'discount')::numeric, (v_quote->>'addons_total')::numeric,
    (v_quote->>'service_charge')::numeric, (v_quote->>'tourism_fee')::numeric, (v_quote->>'municipality_fee')::numeric, (v_quote->>'vat')::numeric, (v_quote->>'total')::numeric,
    v_quote->>'promo_code', nullif(trim(coalesce(p->>'special_requests','')),''), nullif(trim(coalesce(p->>'internal_notes','')),''), v_bed,
    v_source, nullif(p->>'created_by','')::uuid, nullif(v_quote->'offer', 'null'::jsonb)
  ) returning id into v_id;

  for v_line in select * from jsonb_array_elements(coalesce(v_quote->'addons', '[]'::jsonb)) loop
    insert into public.bk_booking_addons (booking_id, addon_id, quantity, unit_price_omr, total_omr, taxable, note)
    values (v_id, (v_line->>'addon_id')::uuid, (v_line->>'quantity')::int, (v_line->>'unit_price')::numeric,
            (v_line->>'total')::numeric, (v_line->>'taxable')::boolean, nullif(trim(coalesce(v_line->>'note','')),''));
  end loop;

  perform public.bk_schedule_booking_messages(v_id);

  return (select to_jsonb(b) from public.bk_bookings b where b.id = v_id);
end $$;
