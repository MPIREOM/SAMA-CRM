-- ============================================================================
-- SAMA — Migration 0032 — An offer can include breakfast
-- The owner's holiday offer (30 Dec 2026) promises breakfast in its text, but a
-- booking listed none and the form still sold it at OMR 5 a night.
--
-- An offer may now carry "breakfast": true (the switch on the staff page
-- /offers). A stay priced with it gets the breakfast add-on for every night at
-- no charge: the same kind of line as a paid one, so bk_create_booking (0030,
-- unchanged) saves it and the confirmation, the emails and the desk show it.
-- What the guest pays does not change.
--
-- bk_offer_for and bk_quote_at are the ones of 0030 plus this. No table changes.
-- Without the switch every price and every line comes out exactly as before, so
-- this file can be applied before the app.
--
-- Reverse: switch breakfast off in the offers, then run bk_offer_for and
-- bk_quote_at from 0030 again.
-- ============================================================================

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
        'nights', (v_o->>'nights')::int, 'with_code', coalesce((v_o->>'with_code')::boolean, false), 'discount', v_cut)
        || case when coalesce((v_o->>'breakfast')::boolean, false) then jsonb_build_object('breakfast', true) else '{}'::jsonb end;
    end if;
  end loop;
  return v_best;
end $$;

revoke all on function public.bk_offer_for(text, date, date, numeric, date, text) from public, anon, authenticated;
grant execute on function public.bk_offer_for(text, date, date, numeric, date, text) to service_role;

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
  v_breakfast boolean := false;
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

  -- Breakfast an offer includes (0032): a line at no charge for every night, so
  -- the guest's papers and the desk both show it. A paid one is then left out.
  if coalesce((v_offer->>'breakfast')::boolean, false) then
    select * into v_ad from public.bk_addons a where a.slug = 'breakfast';
    if found then
      v_breakfast := true;
      v_addon_lines := v_addon_lines || jsonb_build_object(
        'addon_id', v_ad.id, 'slug', v_ad.slug, 'kind', v_ad.kind,
        'name_en', v_ad.name_en, 'name_ar', v_ad.name_ar,
        'unit', v_ad.unit, 'quantity', 1, 'unit_price', 0,
        'total', 0, 'taxable', v_ad.taxable, 'note', null);
    end if;
  end if;

  -- Add-ons: price always from the catalogue, never from the caller.
  if p_addons is not null and jsonb_typeof(p_addons) = 'array' then
    for v_item in select * from jsonb_array_elements(p_addons) loop
      v_qty := coalesce((v_item->>'quantity')::int, 0);
      if v_qty <= 0 then continue; end if;
      select * into v_ad from public.bk_addons a
       where a.is_active and (a.id::text = v_item->>'addon_id' or a.slug = v_item->>'slug')
       limit 1;
      if not found then raise exception 'addon_not_found' using errcode = '22023'; end if;
      if v_breakfast and v_ad.slug = 'breakfast' then continue; end if;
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
