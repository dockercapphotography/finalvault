-- 191_order_page.sql
-- Order page: customers scan one permanent code, pick items, leave their name
-- and email, and pay with Venmo, PayPal, cash and so on. Every order is a
-- normal invoice (client included), marked with an order number and an event.
--
--   order_pages       one per photographer: the address, open or closed, looks
--   order_events      "Fan Expo 2026"; order numbers start at 1 for each
--   order_page_items  which invoice items are for sale, with photo and choices
--   invoice_orders    the order details of an invoice (one row per order)
--
--   Customers (no sign-in) only go through get_order_page, place_order,
--   get_order and set_order_method; they can't read any table. Prices come
--   from the database, never from the browser.
--   Photographers: open_order_page, start_order_event, mark_invoice_paid (any
--   sent invoice), send_order_receipt (cash orders).
--
-- Photos for the page are public by design and stored next to the logos
-- (photographers/<id>/logos/order-...), which the Worker already serves.
-- New orders use the bell and the push function that messages use; both get
-- their own switch ("orders").
--
-- Run after: 190_tools.sql, BEFORE the app update.

begin;

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  name text not null,
  next_number integer not null default 1,
  created_at timestamptz not null default now(),
  constraint order_events_owner_key unique (id, photographer_id),
  constraint order_events_name_check check (char_length(btrim(name)) between 1 and 80)
);
create index order_events_photographer on public.order_events (photographer_id, created_at desc);

create table public.order_pages (
  photographer_id uuid primary key references public.photographers(id) on delete cascade,
  slug text not null unique,
  is_open boolean not null default false,
  headline text not null default 'Take home more',
  cover_key text,
  cover_y smallint not null default 25,
  methods text[] not null default array['venmo', 'paypal', 'cashapp', 'zelle', 'kofi', 'cash'],
  cash_receipts boolean not null default true,
  event_id uuid not null,
  created_at timestamptz not null default now(),
  constraint order_pages_event_fkey foreign key (event_id, photographer_id) references public.order_events (id, photographer_id),
  constraint order_pages_headline_check check (char_length(headline) between 1 and 40),
  constraint order_pages_cover_check check (cover_key is null or cover_key like 'photographers/' || photographer_id::text || '/logos/%'),
  constraint order_pages_cover_y_check check (cover_y between 0 and 100),
  constraint order_pages_methods_check check (methods <@ array['venmo', 'paypal', 'cashapp', 'zelle', 'kofi', 'cash'])
);

create table public.order_page_items (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null default auth.uid() references public.photographers(id) on delete cascade,
  catalog_item_id uuid not null references public.invoice_catalog_items(id) on delete cascade,
  blurb text,
  photo_key text,
  choices jsonb not null default '[]'::jsonb,        -- [{ "name": "Blue", "sold_out": false }]
  sold_out boolean not null default false,
  visible boolean not null default true,
  on_sign boolean not null default true,
  deal_item_id uuid references public.order_page_items(id) on delete set null,
  deal_qty integer,                                  -- "Three edits" = 3 of deal_item_id
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint order_page_items_once unique (photographer_id, catalog_item_id),
  constraint order_page_items_blurb_check check (char_length(blurb) <= 120),
  constraint order_page_items_photo_check check (photo_key is null or photo_key like 'photographers/' || photographer_id::text || '/logos/%'),
  constraint order_page_items_choices_check check (jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) <= 20 and octet_length(choices::text) <= 4000),
  constraint order_page_items_deal_check check (deal_qty is null or deal_qty between 2 and 50)
);

create table public.invoice_orders (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  event_id uuid not null,
  order_number integer not null,
  customer_name text not null,
  method text not null,                              -- how the customer said they'd pay
  photos text,                                       -- photo numbers, for the photographer only
  token text not null unique,                        -- the customer's own order page
  submit_key uuid not null,                          -- the same tap twice is one order
  receipt_sent_at timestamptz,
  placed_at timestamptz not null default now(),
  constraint invoice_orders_event_fkey foreign key (event_id, photographer_id) references public.order_events (id, photographer_id) on delete cascade,
  constraint invoice_orders_number_key unique (event_id, order_number),
  constraint invoice_orders_submit_key unique (photographer_id, submit_key),
  constraint invoice_orders_photos_check check (char_length(photos) <= 500),
  constraint invoice_orders_method_check check (method in ('venmo', 'paypal', 'cashapp', 'zelle', 'kofi', 'cash'))
);
create index invoice_orders_recent on public.invoice_orders (photographer_id, placed_at desc);

alter table public.bell_notification_preferences add column orders boolean not null default true;
alter table public.push_notification_preferences add column orders boolean not null default true;

-- ── Who can do what ──────────────────────────────────────────────────────
alter table public.order_events enable row level security;
alter table public.order_pages enable row level security;
alter table public.order_page_items enable row level security;
alter table public.invoice_orders enable row level security;

create policy "Photographers manage own order events" on public.order_events
  for all to authenticated
  using ((select auth.uid()) = photographer_id) with check ((select auth.uid()) = photographer_id);
create policy "Photographers manage own order page" on public.order_pages
  for all to authenticated
  using ((select auth.uid()) = photographer_id) with check ((select auth.uid()) = photographer_id);
create policy "Photographers manage own order items" on public.order_page_items
  for all to authenticated
  using ((select auth.uid()) = photographer_id)
  with check ((select auth.uid()) = photographer_id
    and exists (select 1 from public.invoice_catalog_items c
                 where c.id = catalog_item_id and c.photographer_id = (select auth.uid())));
create policy "Photographers manage own invoice orders" on public.invoice_orders
  for all to authenticated
  using ((select auth.uid()) = photographer_id) with check ((select auth.uid()) = photographer_id);

revoke all on public.order_events, public.order_pages, public.order_page_items, public.invoice_orders from public, anon, authenticated;
-- The address, numbers and tokens are set by the functions below only.
grant select, update (name) on public.order_events to authenticated;
grant select, update (is_open, headline, cover_key, cover_y, methods, cash_receipts, event_id) on public.order_pages to authenticated;
grant select, insert, update, delete on public.order_page_items to authenticated;
grant select, update (photos) on public.invoice_orders to authenticated;
grant all on public.order_events, public.order_pages, public.order_page_items, public.invoice_orders to service_role;

-- ── Photographer ─────────────────────────────────────────────────────────

-- The page, made on first use. Its address comes from the business name and
-- never changes, so a printed code keeps working.
create function public.open_order_page() returns public.order_pages
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_page order_pages;
  v_base text;
  v_slug text;
  v_event uuid;
  v_try integer := 1;
begin
  if v_uid is null then raise exception 'Not signed in.' using errcode = 'insufficient_privilege'; end if;
  perform pg_advisory_xact_lock(hashtext('order_page:' || v_uid::text));
  select * into v_page from order_pages where photographer_id = v_uid;
  if found then return v_page; end if;

  select left(btrim(regexp_replace(lower(coalesce(nullif(btrim(business_name), ''), nullif(btrim(display_name), ''), 'studio')), '[^a-z0-9]+', '-', 'g'), '-'), 40)
    into v_base from photographers where id = v_uid;
  v_base := coalesce(nullif(btrim(v_base, '-'), ''), 'studio');
  v_slug := v_base;
  while exists (select 1 from order_pages where slug = v_slug) loop
    v_try := v_try + 1;
    v_slug := v_base || '-' || v_try;
  end loop;
  insert into order_events (photographer_id, name) values (v_uid, 'My first event') returning id into v_event;
  insert into order_pages (photographer_id, slug, event_id) values (v_uid, v_slug, v_event) returning * into v_page;
  return v_page;
end $$;

create function public.start_order_event(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_event uuid;
begin
  if v_uid is null then raise exception 'Not signed in.' using errcode = 'insufficient_privilege'; end if;
  insert into order_events (photographer_id, name) values (v_uid, btrim(p_name)) returning id into v_event;
  update order_pages set event_id = v_event where photographer_id = v_uid;
  return v_event;
end $$;

-- Logs a payment for everything still owed on a sent invoice. Returns the
-- payment, or null when there was nothing left to pay, so tapping twice (or
-- on two devices) never pays an invoice twice. Runs with the caller's rights.
create function public.mark_invoice_paid(p_invoice uuid, p_method text, p_date date) returns uuid
language plpgsql set search_path = public as $$
declare
  v_status text;
  v_balance numeric;
  v_payment uuid;
begin
  select status into v_status from invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found.' using errcode = 'no_data_found'; end if;
  if v_status <> 'sent' then raise exception 'Only a sent invoice can be marked paid.' using errcode = 'check_violation'; end if;
  select balance_due into v_balance from invoice_totals where invoice_id = p_invoice;
  if coalesce(v_balance, 0) <= 0 then return null; end if;
  insert into invoice_payments (invoice_id, amount, paid_date, method)
  values (p_invoice, v_balance, coalesce(p_date, current_date), p_method) returning id into v_payment;
  return v_payment;
end $$;

-- A receipt for an order paid in cash; the payment apps send their own.
-- Sent once per order, only while the switch on the order page is on.
create function public.send_order_receipt(p_invoice uuid) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  o record;
  v_key text;
  v_rows text;
  v_html text;
begin
  select io.*, i.client_email, i.invoice_number, t.total, t.payment_status, e.name as event_name, p.cash_receipts,
         coalesce(nullif(ph.business_name, ''), ph.display_name, 'Your photographer') as studio, ph.logo_r2_key,
         (select ip.method from invoice_payments ip where ip.invoice_id = i.id order by ip.created_at desc limit 1) as paid_with
    into o
    from invoice_orders io
    join invoices i on i.id = io.invoice_id
    join invoice_totals t on t.invoice_id = i.id
    join order_events e on e.id = io.event_id
    join order_pages p on p.photographer_id = io.photographer_id
    join photographers ph on ph.id = io.photographer_id
   where io.invoice_id = p_invoice and io.photographer_id = auth.uid() and i.status = 'sent'
     for update of io;
  if not found or o.receipt_sent_at is not null or not o.cash_receipts or o.payment_status <> 'paid'
     or o.paid_with is distinct from 'cash' or nullif(btrim(o.client_email), '') is null then
    return false;
  end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then return false; end if;

  select string_agg('<tr><td style="padding:8px 0;color:#111111;font-size:14px;">' || fv_escape_html(
           case when l.quantity <> 1 then trim_scale(l.quantity)::text || ' × ' else '' end || l.title || coalesce(', ' || l.description, '')) ||
           '</td><td style="padding:8px 0;color:#111111;font-size:14px;text-align:right;">$' ||
           to_char(l.quantity * l.unit_price, 'FM999,999,990.00') || '</td></tr>', '' order by l.sort_order)
    into v_rows from invoice_line_items l where l.invoice_id = p_invoice;

  v_html := '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,''Segoe UI'',sans-serif;">' ||
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 20px;"><tr><td align="center">' ||
    '<table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;">' ||
    '<tr><td style="background:#111111;padding:24px 32px;text-align:center;">' ||
    case when o.logo_r2_key is not null
      then '<img src="https://finalvault-worker.sitranephotography.workers.dev/logo/' || fv_escape_html(o.logo_r2_key) || '" alt="' || fv_escape_html(o.studio) || '" height="40" style="display:inline-block;max-width:200px;max-height:40px;object-fit:contain;border:0;" />'
      else '<p style="margin:0;color:#ffffff;font-size:15px;font-weight:600;">' || fv_escape_html(o.studio) || '</p>' end ||
    '</td></tr><tr><td style="padding:28px 32px;">' ||
    '<p style="margin:0 0 4px;color:#111111;font-size:20px;font-weight:700;">Thanks for your order</p>' ||
    '<p style="margin:0 0 20px;color:#6b7280;font-size:13px;">Order ' || o.order_number || ', ' || fv_escape_html(o.event_name) || '</p>' ||
    '<table cellpadding="0" cellspacing="0" width="100%">' || v_rows ||
    '<tr><td style="padding:12px 0 0;border-top:1px solid #e5e7eb;color:#111111;font-size:15px;font-weight:700;">Paid in cash</td>' ||
    '<td style="padding:12px 0 0;border-top:1px solid #e5e7eb;color:#111111;font-size:15px;font-weight:700;text-align:right;">$' || to_char(o.total, 'FM999,999,990.00') || '</td></tr></table>' ||
    '<p style="margin:20px 0 0;color:#6b7280;font-size:12px;">Invoice #' || o.invoice_number || '</p>' ||
    '</td></tr></table></td></tr></table></body></html>';

  perform fv_resend_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', regexp_replace(o.studio, '[<>"\r\n]', '', 'g') || ' <noreply@mail.final-vault.app>',
      'to', jsonb_build_array(o.client_email),
      'subject', 'Your receipt from ' || o.studio,
      'html', v_html));
  update invoice_orders set receipt_sent_at = now() where invoice_id = p_invoice;
  return true;
end $$;

-- ── Customer (no sign-in) ────────────────────────────────────────────────

-- The ways to pay that are switched on and set up: [{ "id": "venmo", "value": "https://..." }]
create function public.fv_order_methods(p_photographer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'value', case when m.id = 'cash' then null else btrim(ph.payment_links ->> m.id) end) order by m.ord), '[]'::jsonb)
    from order_pages p
    join photographers ph on ph.id = p.photographer_id
    cross join unnest(array['venmo', 'paypal', 'cashapp', 'zelle', 'kofi', 'cash']) with ordinality as m(id, ord)
   where p.photographer_id = p_photographer and m.id = any (p.methods)
     and (m.id = 'cash' or nullif(btrim(ph.payment_links ->> m.id), '') is not null)
$$;

create function public.get_order_page(p_slug text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''),
    'logo_key', ph.logo_r2_key,
    'headline', p.headline, 'cover_key', p.cover_key, 'cover_y', p.cover_y,
    'open', p.is_open,
    'methods', fv_order_methods(p.photographer_id),
    'items', (select coalesce(json_agg(json_build_object(
        'id', oi.id, 'name', c.name, 'price', c.default_unit_price, 'blurb', oi.blurb, 'photo_key', oi.photo_key,
        'choices', oi.choices, 'sold_out', oi.sold_out, 'deal_item_id', oi.deal_item_id, 'deal_qty', oi.deal_qty
      ) order by oi.sort_order, oi.created_at), '[]'::json)
      from order_page_items oi join invoice_catalog_items c on c.id = oi.catalog_item_id
     where oi.photographer_id = p.photographer_id and oi.visible and c.active and c.default_unit_price > 0))
  from order_pages p join photographers ph on ph.id = p.photographer_id
  where p.slug = lower(btrim(p_slug))
$$;

-- p_items: [{ "id": order_page_items.id, "qty": 1, "choice": "Blue" }]. p_total is
-- what the customer saw; a different total means a price changed meanwhile.
create function public.place_order(p_slug text, p_key uuid, p_name text, p_email text, p_method text, p_items jsonb, p_total numeric)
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
  v_ord integer := 0;
  v_summary text;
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
  if char_length(v_name) not between 1 and 100 then return json_build_object('error', 'name'); end if;
  if char_length(v_email) > 200 or v_email !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then return json_build_object('error', 'email'); end if;
  if not exists (select 1 from jsonb_array_elements(fv_order_methods(v_page.photographer_id)) m where m ->> 'id' = p_method) then
    return json_build_object('error', 'method');
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    return json_build_object('error', 'empty');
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
  if v_total is distinct from p_total then return json_build_object('error', 'changed'); end if;

  -- The same email is the same client. Details already saved are never changed.
  select id into v_client from clients
   where photographer_id = v_page.photographer_id and lower(btrim(email)) = v_email order by created_at limit 1;
  if v_client is null then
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

  update order_events set next_number = next_number + 1 where id = v_page.event_id returning next_number - 1 into v_number;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into invoice_orders (invoice_id, photographer_id, event_id, order_number, customer_name, method, token, submit_key)
  values (v_invoice, v_page.photographer_id, v_page.event_id, v_number, v_name, p_method, v_token, p_key);

  begin
    select string_agg(case when quantity <> 1 then trim_scale(quantity)::text || ' × ' else '' end || title || coalesce(' (' || description || ')', ''), ', ' order by sort_order)
      into v_summary from invoice_line_items where invoice_id = v_invoice;
    v_summary := left(v_summary, 120) || ', $' || to_char(v_total, 'FM999,999,990.00');
    insert into notifications (photographer_id, type, title, body, url)
    values (v_page.photographer_id, 'order_placed', 'Order ' || v_number || ': ' || v_name, v_summary, '/financials?view=orders');
    select orders into v_push from push_notification_preferences where photographer_id = v_page.photographer_id;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';
    if coalesce(v_push, true) and v_secret is not null then
      perform net.http_post(
        url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-activity-push',
        headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
        body := jsonb_build_object('mode', 'message', 'photographerId', v_page.photographer_id,
          'title', 'Order ' || v_number || ': ' || v_name, 'body', v_summary, 'url', '/financials?view=orders'));
    end if;
  exception when others then
    raise warning 'Order notification failed: %', sqlerrm; -- the order itself still counts
  end;

  return json_build_object('token', v_token, 'number', v_number);
end $$;

-- The customer's own order page.
create function public.get_order(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'slug', p.slug, 'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''), 'logo_key', ph.logo_r2_key,
    'number', o.order_number, 'name', o.customer_name, 'method', o.method,
    'state', case when i.status = 'void' then 'cancelled' when t.payment_status = 'paid' then 'paid' else 'waiting' end,
    'total', t.total, 'balance', t.balance_due,
    'methods', fv_order_methods(o.photographer_id),
    'items', (select json_agg(json_build_object('title', l.title, 'choice', l.description, 'qty', l.quantity, 'price', l.unit_price) order by l.sort_order)
                from invoice_line_items l where l.invoice_id = i.id))
  from invoice_orders o
  join invoices i on i.id = o.invoice_id
  join invoice_totals t on t.invoice_id = i.id
  join order_pages p on p.photographer_id = o.photographer_id
  join photographers ph on ph.id = o.photographer_id
  where o.token = p_token
$$;

-- "Actually, I'll pay cash." Only while the order is still waiting.
create function public.set_order_method(p_token text, p_method text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  o invoice_orders;
begin
  select io.* into o from invoice_orders io join invoices i on i.id = io.invoice_id
   where io.token = p_token and i.status = 'sent'
     and not exists (select 1 from invoice_payments ip where ip.invoice_id = i.id);
  if not found or not exists (select 1 from jsonb_array_elements(fv_order_methods(o.photographer_id)) m where m ->> 'id' = p_method) then
    return false;
  end if;
  update invoice_orders set method = p_method where invoice_id = o.invoice_id;
  update invoices set payment_platform = nullif(p_method, 'cash') where id = o.invoice_id;
  return true;
end $$;

revoke all on function public.open_order_page(), public.start_order_event(text), public.mark_invoice_paid(uuid, text, date),
  public.send_order_receipt(uuid), public.fv_order_methods(uuid), public.get_order_page(text),
  public.place_order(text, uuid, text, text, text, jsonb, numeric), public.get_order(text), public.set_order_method(text, text)
  from public, anon, authenticated;
grant execute on function public.open_order_page(), public.start_order_event(text), public.mark_invoice_paid(uuid, text, date),
  public.send_order_receipt(uuid) to authenticated;
grant execute on function public.get_order_page(text), public.place_order(text, uuid, text, text, text, jsonb, numeric),
  public.get_order(text), public.set_order_method(text, text) to anon, authenticated;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Removes the order page. The invoices and clients that orders made stay.
--   drop function public.set_order_method(text, text), public.get_order(text), public.place_order(text, uuid, text, text, text, jsonb, numeric),
--     public.get_order_page(text), public.fv_order_methods(uuid), public.send_order_receipt(uuid), public.mark_invoice_paid(uuid, text, date),
--     public.start_order_event(text), public.open_order_page();
--   drop table public.invoice_orders, public.order_page_items, public.order_pages, public.order_events;
--   alter table public.bell_notification_preferences drop column orders;
--   alter table public.push_notification_preferences drop column orders;
