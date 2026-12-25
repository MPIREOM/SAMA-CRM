-- ============================================================================
-- SAMA — Migration 0019 — The final price is a whole rial (owner, 25 Dec 2026)
-- Same body as bk_quote in 0015; only v_total changes, from 3 decimals to 0
-- (half away from zero: 58.800 → 59, 180.232 → 180). Room, add-on and tax lines
-- stay exact, so VAT is stated to the baisa; the app shows the difference as a
-- "Rounding" line (roundingOf in src/lib/booking-engine/pricing.ts).
-- bk_create_booking stores what bk_quote returns, so website, staff and phone
-- bookings all follow. Bookings already made are not touched.
-- Deploy the app first, then apply. Reverse: run bk_quote from 0015 again.
-- ============================================================================

create or replace function public.bk_quote(
  p_room_type_id uuid, p_check_in date, p_check_out date,
  p_adults int default 2, p_children int default 0, p_promo_code text default null,
  p_addons jsonb default null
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
  v_vat numeric := 0;
  v_vat_base numeric;
  v_total numeric;
  v_code jsonb;
  v_promo_valid boolean := false;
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
      v_discount_pct := coalesce((v_code->>'percent')::numeric, 0);
      v_discount := round(v_subtotal * v_discount_pct / 100.0, 3);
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
  if coalesce((v_taxes->>'vat_enabled')::boolean, true) then
    v_vat_base := case when coalesce((v_taxes->>'vat_on_fees')::boolean, true)
                       then v_taxable + v_service + v_tourism else v_taxable end;
    v_vat := round(v_vat_base * coalesce((v_taxes->>'vat_pct')::numeric, 5) / 100.0, 3);
  end if;
  -- The guest pays a whole rial; the lines above keep their baisa (0019).
  v_total := round(v_taxable + v_service + v_tourism + v_vat + v_addons_untaxed, 0);

  return jsonb_build_object(
    'room_type_id', p_room_type_id,
    'slug', v_rt.slug,
    'check_in', p_check_in, 'check_out', p_check_out,
    'nights', p_check_out - p_check_in,
    'adults', p_adults, 'children', p_children,
    'nightly', v_nightly,
    'room_subtotal', v_subtotal,
    'promo_code', case when v_promo_valid then upper(trim(p_promo_code)) else null end,
    'promo_valid', v_promo_valid,
    'discount_pct', v_discount_pct,
    'discount', v_discount,
    'addons', v_addon_lines,
    'addons_total', round(v_addons_taxable + v_addons_untaxed, 3),
    'service_charge', v_service,
    'tourism_fee', v_tourism,
    'vat', v_vat,
    'total', v_total,
    'taxes', jsonb_build_object(
      'service_charge_pct', coalesce((v_taxes->>'service_charge_pct')::numeric, 8),
      'tourism_fee_pct', coalesce((v_taxes->>'tourism_fee_pct')::numeric, 4),
      'vat_pct', coalesce((v_taxes->>'vat_pct')::numeric, 5),
      'service_charge_enabled', coalesce((v_taxes->>'service_charge_enabled')::boolean, true),
      'tourism_fee_enabled', coalesce((v_taxes->>'tourism_fee_enabled')::boolean, true),
      'vat_enabled', coalesce((v_taxes->>'vat_enabled')::boolean, true),
      'vat_on_fees', coalesce((v_taxes->>'vat_on_fees')::boolean, true)
    ),
    'available_count', public.bk_available_count(p_room_type_id, p_check_in, p_check_out),
    'web_available_count', public.bk_web_available_count(p_room_type_id, p_check_in, p_check_out),
    'min_stay', public.bk_min_stay(p_room_type_id, p_check_in),
    'fits_capacity', (coalesce(p_adults,2) <= v_rt.max_adults and coalesce(p_children,0) <= v_rt.max_children)
  );
end $$;
