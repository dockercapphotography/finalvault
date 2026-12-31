-- 193_order_tips.sql
-- Order page: tips, on top of an order or on their own. Off until switched on.
--
--   order_pages  tips_on, tip_amounts (three suggestions), tip_text, tip_on_sign
--   invoice_orders.order_number  empty for a tip without an order
--   place_order  new last parameter p_tip; a tip is the invoice line "Tip"
--     (no catalog item, never taxed)
--   get_order_page  returns "tips": { "text", "amounts" }, or null when off
--
-- Run after: 192_order_photos.sql, together with the app update.

begin;

-- "Booth Tip" is a client without an email.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'email' and is_nullable = 'NO') then
    raise exception '193 stopped, nothing changed: clients.email may not be empty';
  end if;
end $$;

alter table public.order_pages
  add column tips_on boolean not null default false,
  add column tip_amounts numeric(6, 2)[] not null default array[5, 10, 20],
  add column tip_text text not null default 'Thanks for supporting our work',
  add column tip_on_sign boolean not null default true,
  add constraint order_pages_tip_amounts_check check (cardinality(tip_amounts) = 3 and array_position(tip_amounts, null) is null and 1 <= all (tip_amounts) and 1000 >= all (tip_amounts)),
  add constraint order_pages_tip_text_check check (char_length(tip_text) <= 80);
grant update (tips_on, tip_amounts, tip_text, tip_on_sign) on public.order_pages to authenticated;

alter table public.invoice_orders alter column order_number drop not null;

create or replace function public.get_order_page(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''),
    'logo_key', ph.logo_r2_key,
    'headline', p.headline, 'cover_key', p.cover_key, 'cover_x', p.cover_x, 'cover_y', p.cover_y, 'cover_zoom', p.cover_zoom,
    'open', p.is_open,
    'tips', case when p.tips_on then json_build_object('text', p.tip_text, 'amounts', p.tip_amounts) end,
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

drop function public.place_order(text, uuid, text, text, text, jsonb, numeric);
-- p_items: [{ "id": order_page_items.id, "qty": 1, "choice": "Blue" }]. p_total is
-- what the customer saw, tip included; a different total means a price changed
-- meanwhile. No items and a tip is fine: that needs no name or email, gets no
-- order number and goes on the shared client "Booth Tip".
create function public.place_order(p_slug text, p_key uuid, p_name text, p_email text, p_method text, p_items jsonb, p_total numeric, p_tip numeric default 0)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  v_page order_pages;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text;
  v_number integer;
  v_client uuid;
  v_invoice uuid;
  v_total numeric := 0;
  v_tip numeric := coalesce(p_tip, 0);
  v_tip_only boolean;
  v_ord integer := 0;
  v_summary text;
  v_title text;
  v_push boolean;
  v_secret text;
  v_item record;
  r record;
begin
  select * into v_page from order_pages where slug = lower(btrim(p_slug));
  if not found then return json_build_object('error', 'not_found'); end if;
  if p_key is null then return json_build_object('error', 'empty'); end if;

  -- One order at a time per photographer: numbers stay in order, and the same
  -- tap sent twice finds the first one.
  perform pg_advisory_xact_lock(hashtext('order:' || v_page.photographer_id::text));
  select token, order_number into v_token, v_number from invoice_orders
   where photographer_id = v_page.photographer_id and submit_key = p_key;
  if found then return json_build_object('token', v_token, 'number', v_number); end if;

  select * into v_page from order_pages where photographer_id = v_page.photographer_id;
  if not v_page.is_open then return json_build_object('error', 'closed'); end if;
  if v_tip < 0 or v_tip > 1000 or v_tip <> round(v_tip, 2) or (v_tip > 0 and not v_page.tips_on) then return json_build_object('error', 'changed'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 30 or (jsonb_array_length(p_items) = 0 and v_tip = 0) then
    return json_build_object('error', 'empty');
  end if;
  v_tip_only := jsonb_array_length(p_items) = 0;
  if v_tip_only then v_email := null; end if;
  if char_length(v_name) > 100 or (v_name = '' and not v_tip_only) then return json_build_object('error', 'name'); end if;
  if not v_tip_only and (char_length(v_email) > 200 or v_email !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$') then return json_build_object('error', 'email'); end if;
  if not exists (select 1 from jsonb_array_elements(fv_order_methods(v_page.photographer_id)) m where m ->> 'id' = p_method) then
    return json_build_object('error', 'method');
  end if;

  -- Someone playing with the page can't bury the photographer.
  if (select count(*) from invoice_orders where photographer_id = v_page.photographer_id and placed_at > now() - interval '10 minutes') >= 60
     or (select count(*) from invoice_orders io join invoices i on i.id = io.invoice_id
          where io.photographer_id = v_page.photographer_id and lower(i.client_email) = v_email
            and i.status = 'sent' and io.placed_at > now() - interval '1 hour'
            and not exists (select 1 from invoice_payments ip where ip.invoice_id = i.id)) >= 5 then
    return json_build_object('error', 'busy');
  end if;

  -- Check everything before writing anything.
  for r in select value as line from jsonb_array_elements(p_items) loop
    if coalesce(r.line ->> 'qty', '') !~ '^[0-9]{1,2}$' or (r.line ->> 'qty')::integer not between 1 and 50
       or coalesce(r.line ->> 'id', '') !~ '^[0-9a-f-]{36}$' then
      return json_build_object('error', 'changed');
    end if;
    select oi.choices, c.default_unit_price as price into v_item
      from order_page_items oi join invoice_catalog_items c on c.id = oi.catalog_item_id
     where oi.id = (r.line ->> 'id')::uuid and oi.photographer_id = v_page.photographer_id
       and oi.visible and not oi.sold_out and c.active and c.default_unit_price > 0;
    if not found or (jsonb_array_length(v_item.choices) > 0 and not exists (
         select 1 from jsonb_array_elements(v_item.choices) ch
          where ch ->> 'name' = r.line ->> 'choice' and not coalesce((ch ->> 'sold_out')::boolean, false))) then
      return json_build_object('error', 'changed');
    end if;
    v_total := v_total + v_item.price * (r.line ->> 'qty')::integer;
  end loop;
  v_total := v_total + v_tip;
  if v_total is distinct from p_total then return json_build_object('error', 'changed'); end if;

  -- The same email is the same client. Details already saved are never changed.
  if v_tip_only then
    select id into v_client from clients
     where photographer_id = v_page.photographer_id and first_name = 'Booth' and last_name = 'Tip' and nullif(btrim(email), '') is null order by created_at limit 1;
  else
    select id into v_client from clients
     where photographer_id = v_page.photographer_id and lower(btrim(email)) = v_email order by created_at limit 1;
  end if;
  if v_client is null and v_tip_only then
    insert into clients (photographer_id, first_name, last_name) values (v_page.photographer_id, 'Booth', 'Tip') returning id into v_client;
  elsif v_client is null then
    insert into clients (photographer_id, first_name, last_name, email)
    values (v_page.photographer_id, split_part(v_name, ' ', 1), btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), v_email)
    returning id into v_client;
  end if;

  insert into invoices (photographer_id, client_id, status, payment_platform)
  values (v_page.photographer_id, v_client, 'sent', nullif(p_method, 'cash')) returning id into v_invoice;

  for r in select value as line from jsonb_array_elements(p_items) loop
    v_ord := v_ord + 1;
    insert into invoice_line_items (invoice_id, catalog_item_id, title, description, quantity, unit_price, taxable, sort_order)
    select v_invoice, c.id, c.name, case when jsonb_array_length(oi.choices) > 0 then r.line ->> 'choice' end,
           (r.line ->> 'qty')::integer, c.default_unit_price, c.taxable_default, v_ord
      from order_page_items oi join invoice_catalog_items c on c.id = oi.catalog_item_id
     where oi.id = (r.line ->> 'id')::uuid;
  end loop;

  if v_tip > 0 then
    insert into invoice_line_items (invoice_id, title, quantity, unit_price, taxable, sort_order)
    values (v_invoice, 'Tip', 1, v_tip, false, v_ord + 1);
  end if;

  if not v_tip_only then
    update order_events set next_number = next_number + 1 where id = v_page.event_id returning next_number - 1 into v_number;
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into invoice_orders (invoice_id, photographer_id, event_id, order_number, customer_name, method, token, submit_key)
  values (v_invoice, v_page.photographer_id, v_page.event_id, v_number, v_name, p_method, v_token, p_key);

  begin
    select string_agg(case when quantity <> 1 then trim_scale(quantity)::text || ' × ' else '' end || title || coalesce(' (' || description || ')', ''), ', ' order by sort_order)
      into v_summary from invoice_line_items where invoice_id = v_invoice;
    v_title := case when v_tip_only then coalesce('Tip from ' || nullif(v_name, ''), 'New tip') else 'Order ' || v_number || ': ' || v_name end;
    v_summary := left(v_summary, 120) || ', $' || to_char(v_total, 'FM999,999,990.00');
    insert into notifications (photographer_id, type, title, body, url)
    values (v_page.photographer_id, 'order_placed', v_title, v_summary, '/financials?view=orders');
    select orders into v_push from push_notification_preferences where photographer_id = v_page.photographer_id;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';
    if coalesce(v_push, true) and v_secret is not null then
      perform net.http_post(
        url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-activity-push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
        body := jsonb_build_object('mode', 'message', 'photographerId', v_page.photographer_id,
          'title', v_title, 'body', v_summary, 'url', '/financials?view=orders'));
    end if;
  exception when others then
    raise warning 'Order notification failed: %', sqlerrm; -- the order itself still counts
  end;

  return json_build_object('token', v_token, 'number', v_number);
end $$;

revoke all on function public.place_order(text, uuid, text, text, text, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.place_order(text, uuid, text, text, text, jsonb, numeric, numeric) to anon, authenticated;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Only while there are no tips without an order. Then run place_order (with
-- its grants) from 191 and get_order_page from 192 again.
--   drop function public.place_order(text, uuid, text, text, text, jsonb, numeric, numeric);
--   alter table public.invoice_orders alter column order_number set not null;
--   alter table public.order_pages drop column tips_on, drop column tip_amounts, drop column tip_text, drop column tip_on_sign;
