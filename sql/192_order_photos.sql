-- 192_order_photos.sql
-- Order page photos: several per item, each with its own framing, and a cover
-- that can be moved and zoomed.
--
--   order_page_items.photos  replaces photo_key; the photo already there moves over:
--     [{ "key": what customers get (framed, small), "src": the whole photo,
--        "x": 50, "y": 50, "zoom": 1 }]   first one = front of the stack
--   order_pages.cover_x, cover_zoom  new; cover_y takes decimals
--   get_order_page  returns "photos" (keys only) instead of "photo_key"
--
-- Run after: 191_order_page.sql, together with the app update.

begin;

alter table public.order_page_items add column photos jsonb not null default '[]'::jsonb;
update public.order_page_items
   set photos = jsonb_build_array(jsonb_build_object('key', photo_key, 'src', photo_key, 'x', 50, 'y', 50, 'zoom', 1))
 where photo_key is not null;
alter table public.order_page_items drop column photo_key;
alter table public.order_page_items add constraint order_page_items_photos_check check (
  jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 8 and octet_length(photos::text) <= 6000
  -- Only files of their own.
  and not jsonb_path_exists(photos, '$[*] ? (!(@.key starts with $p) || !(@.src starts with $p) || (@.key starts with $p) is unknown || (@.src starts with $p) is unknown)',
    jsonb_build_object('p', 'photographers/' || photographer_id::text || '/logos/')));

alter table public.order_pages alter column cover_y type numeric(5, 2);
alter table public.order_pages
  add column cover_x numeric(5, 2) not null default 50,
  add column cover_zoom numeric(4, 2) not null default 1,
  add constraint order_pages_cover_x_check check (cover_x between 0 and 100),
  add constraint order_pages_cover_zoom_check check (cover_zoom between 1 and 5);
grant update (cover_x, cover_zoom) on public.order_pages to authenticated;

create or replace function public.get_order_page(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''),
    'logo_key', ph.logo_r2_key,
    'headline', p.headline, 'cover_key', p.cover_key, 'cover_x', p.cover_x, 'cover_y', p.cover_y, 'cover_zoom', p.cover_zoom,
    'open', p.is_open,
    'methods', fv_order_methods(p.photographer_id),
    'items', (select coalesce(json_agg(json_build_object(
        'id', oi.id, 'name', c.name, 'price', c.default_unit_price, 'blurb', oi.blurb,
        'photos', jsonb_path_query_array(oi.photos, '$[*].key'),
        'choices', oi.choices, 'sold_out', oi.sold_out, 'deal_item_id', oi.deal_item_id, 'deal_qty', oi.deal_qty
      ) order by oi.sort_order, oi.created_at), '[]'::json)
      from order_page_items oi join invoice_catalog_items c on c.id = oi.catalog_item_id
     where oi.photographer_id = p.photographer_id and oi.visible and c.active and c.default_unit_price > 0))
  from order_pages p join photographers ph on ph.id = p.photographer_id
  where p.slug = lower(btrim(p_slug))
$$;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Keeps the first photo of each item. Run get_order_page from 191 again after.
--   alter table public.order_page_items add column photo_key text;
--   update public.order_page_items set photo_key = photos -> 0 ->> 'key';
--   alter table public.order_page_items drop column photos;
--   alter table public.order_pages drop column cover_x, drop column cover_zoom;
