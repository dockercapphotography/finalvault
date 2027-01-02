-- Behaviour tests for 191 to 194 and 201 (order page). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
create or replace function t_try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql; return 'ok';
exception when check_violation then return 'check'; when insufficient_privilege then return 'denied';
  when foreign_key_violation then return 'fk';
end $$;
grant execute on function t_eq(text, anyelement, anyelement), t_try(text) to authenticated, anon;

create or replace function public.fv_escape_html(p text) returns text language sql immutable as $f$ select replace(replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;') $f$; -- made by hand on the live database

insert into photographers (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2') on conflict do nothing;
update photographers set business_name = 'Docker Cap & Co.', payment_links = '{"venmo":"https://venmo.com/dockercap","paypal":" "}' where id = '00000000-0000-0000-0000-0000000000a1';
update photographers set business_name = 'Docker Cap & Co.' where id = '00000000-0000-0000-0000-0000000000a2';
insert into invoice_catalog_items (id, photographer_id, name, default_unit_price, taxable_default) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'One edit', 10, false),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', 'Hat', 20, true),
  ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000a2', 'Not yours', 1, true);

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
select t_eq('second studio takes the plain address', (open_order_page()).slug, 'docker-cap-co');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t_eq('same name gets its own address', (open_order_page()).slug, 'docker-cap-co-2');
select t_eq('opening again returns the same page', (open_order_page()).slug, 'docker-cap-co-2');
insert into order_page_items (id, catalog_item_id, choices, sort_order) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '[]', 1),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', '[{"name":"Blue"},{"name":"Red","sold_out":true}]', 2);
select t_eq('cannot sell someone else''s item', t_try($q$insert into order_page_items (catalog_item_id) values ('00000000-0000-0000-0000-0000000000c9')$q$), 'denied');
select t_eq('cannot change the address', t_try($q$update order_pages set slug = 'x'$q$), 'denied');
select t_eq('cannot use an event of someone else', t_try(format('update order_pages set event_id = %L', gen_random_uuid())), 'fk');
select t_eq('photo must be own', t_try($q$update order_page_items set photos = '[{"key":"photographers/00000000-0000-0000-0000-0000000000a2/logos/x.jpg","src":"photographers/00000000-0000-0000-0000-0000000000a2/logos/x.jpg"}]'$q$), 'check');
select t_eq('photo needs both files', t_try($q$update order_page_items set photos = jsonb_build_array(jsonb_build_object('key', 'photographers/' || photographer_id || '/logos/x.jpg'))$q$), 'check');
select t_eq('photo file must be text', t_try($q$update order_page_items set photos = jsonb_build_array(jsonb_build_object('src', 5, 'key', 'photographers/' || photographer_id || '/logos/x.jpg'))$q$), 'check');
select t_eq('two own photos are fine', t_try($q$update order_page_items set photos = jsonb_build_array(jsonb_build_object('key', 'photographers/' || photographer_id || '/logos/a.jpg', 'src', 'photographers/' || photographer_id || '/logos/b.jpg'), jsonb_build_object('key', 'photographers/' || photographer_id || '/logos/c.jpg', 'src', 'photographers/' || photographer_id || '/logos/d.jpg'))$q$), 'ok');
reset role;

-- customer
create function t_place(p_key text, p_items text, p_total numeric, p_email text default 'Jamie@Example.com ', p_method text default 'venmo', p_name text default ' Jamie  Rivera Lopez ') returns json language sql as
  $$select place_order('docker-cap-co-2', ('00000000-0000-0000-0000-0000000000' || p_key)::uuid, p_name, p_email, p_method, p_items::jsonb, p_total)$$;
grant execute on function t_place to anon;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t_eq('tables are closed to customers', t_try('select count(*) from invoice_orders'), 'denied');
select t_eq('photographer functions are closed too', t_try('select open_order_page()'), 'denied');
select t_eq('unknown page', get_order_page('nope') is null, true);
select t_eq('two items for sale', json_array_length(get_order_page('docker-cap-co-2') -> 'items'), 2);
select t_eq('blank links are not offered', (get_order_page('docker-cap-co-2') -> 'methods')::text, '[{"id": "venmo", "value": "https://venmo.com/dockercap"}, {"id": "cash", "value": null}]');
\set one '[{"id":"00000000-0000-0000-0000-0000000000d1","qty":2}]'
\set hat '[{"id":"00000000-0000-0000-0000-0000000000d1","qty":1},{"id":"00000000-0000-0000-0000-0000000000d2","qty":1,"choice":"Blue"}]'
select t_eq('closed page takes no orders', t_place('01', :'one', 20) ->> 'error', 'closed');
reset role;
update order_pages set is_open = true;
set role anon;
select t_eq('wrong total', t_place('01', :'one', 5) ->> 'error', 'changed');
select t_eq('bad email', t_place('01', :'one', 20, 'jamie') ->> 'error', 'email');
select t_eq('no name', t_place('01', :'one', 20, p_name => ' ') ->> 'error', 'name');
select t_eq('method that is not set up', t_place('01', :'one', 20, p_method => 'paypal') ->> 'error', 'method');
select t_eq('no items', t_place('01', '[]', 0) ->> 'error', 'empty');
select t_eq('negative quantity', t_place('01', '[{"id":"00000000-0000-0000-0000-0000000000d1","qty":-1}]', -10) ->> 'error', 'changed');
select t_eq('choice is required', t_place('01', '[{"id":"00000000-0000-0000-0000-0000000000d2","qty":1}]', 20) ->> 'error', 'changed');
select t_eq('sold-out choice', t_place('01', '[{"id":"00000000-0000-0000-0000-0000000000d2","qty":1,"choice":"Red"}]', 20) ->> 'error', 'changed');
select t_eq('first order is number 1', t_place('01', :'hat', 30) ->> 'number', '1');
select t_eq('the same tap again is the same order', t_place('01', :'hat', 30) ->> 'number', '1');
select t_eq('next order is number 2', t_place('02', :'one', 20, p_method => 'cash', p_name => 'Someone Else') ->> 'number', '2');
reset role;
select t_eq('one client for both', (select count(*) from clients where email = 'jamie@example.com'), 1::bigint);
select t_eq('client name split, kept from the first order', (select first_name || '|' || last_name from clients where email = 'jamie@example.com'), 'Jamie|Rivera Lopez');
select t_eq('the order keeps the name that was typed', (select customer_name from invoice_orders where order_number = 2), 'Someone Else');
select t_eq('two sent invoices with the right totals', (select string_agg(status || total::text, ',' order by total) from invoice_totals), 'sent20.00,sent30.00');
select t_eq('taxable is copied, choice is kept', (select taxable::text || description from invoice_line_items where title = 'Hat'), 'trueBlue');
select t_eq('pay with is set, not for cash', (select string_agg(coalesce(payment_platform, '-'), ',' order by invoice_number) from invoices), 'venmo,-');
select t_eq('the bell knows', (select title || '; ' || body from notifications where type = 'order_placed' order by created_at limit 1), 'Order 1: Jamie Rivera Lopez; One edit, Hat (Blue), $30.00');

select token as tok from invoice_orders where order_number = 1 \gset
set role anon;
select t_eq('order page shows waiting', get_order(:'tok') ->> 'state', 'waiting');
select t_eq('it never shows the email', get_order(:'tok')::text ilike '%jamie@%', false);
select t_eq('customer can change to cash', set_order_method(:'tok', 'cash'), true);
select t_eq('but not to one that is not set up', set_order_method(:'tok', 'zelle'), false);
reset role;

-- photographer
select invoice_id as inv from invoice_orders where order_number = 1 \gset
select invoice_id as inv2 from invoice_orders where order_number = 2 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
select t_eq('someone else sees no orders', (select count(*) from invoice_orders), 0::bigint);
do $$ begin perform mark_invoice_paid((select id from invoices limit 1), 'cash', current_date); raise exception 'FAIL'; exception when no_data_found then null; end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t_eq('photo numbers can be saved', t_try($q$update invoice_orders set photos = '0412'$q$), 'ok');
select t_eq('order numbers can not be changed', t_try('update invoice_orders set order_number = 9'), 'denied');
select t_eq('no receipt before it is paid', send_order_receipt(:'inv'), false);
select t_eq('mark paid logs a payment', mark_invoice_paid(:'inv', 'cash', current_date) is not null, true);
select t_eq('a second tap logs nothing', mark_invoice_paid(:'inv', 'cash', current_date) is null, true);
select t_eq('for the full amount', (select sum(amount) from invoice_payments), 30.00);
reset role;
insert into vault.decrypted_secrets (name, decrypted_secret) select 'resend_api_key', 'k' where not exists (select 1 from vault.decrypted_secrets where name = 'resend_api_key');
set session_replication_role = replica; -- the saved address can't change otherwise
update invoices set client_email = 'jamie@mail.test-studio.com' where id = :'inv';
set session_replication_role = origin;
set role authenticated;
begin;
select t_eq('receipt without a PDF', send_order_receipt(:'inv'), true);
reset role;
select t_eq('has no attachment', (select body ? 'attachments' from net.calls order by id desc limit 1), false);
rollback;
set role authenticated;
begin;
select t_eq('something that is no PDF', send_order_receipt(:'inv', repeat('<script>', 50)), true);
reset role;
select t_eq('is left out', (select body ? 'attachments' from net.calls order by id desc limit 1), false);
rollback;
set role authenticated;
select t_eq('receipt with a PDF', send_order_receipt(:'inv', 'JVBER' || repeat('A', 200)), true);
select t_eq('only once', send_order_receipt(:'inv', 'JVBER' || repeat('A', 200)), false);
reset role;
select t_eq('PDF is attached', (select body -> 'attachments' -> 0 ->> 'filename' from net.calls order by id desc limit 1), 'Receipt_Order_1_Invoice_' || (select invoice_number from invoices where id = :'inv') || '.pdf');
set role authenticated;
update invoices set status = 'void' where id = :'inv2';
select t_eq('new event starts at 1 again', start_order_event('Next con') is not null, true);
reset role;
set role anon;
select t_eq('paid shows on the customer''s page', get_order(:'tok') ->> 'state', 'paid');
select t_eq('and what the receipt needs', (get_order(:'tok') ->> 'event') || (get_order(:'tok') ->> 'paid_with') || (get_order(:'tok') ->> 'paid_on'), 'My first event["cash"]' || current_date);
select t_eq('a paid order keeps its method', set_order_method(:'tok', 'venmo'), false);
select t_eq('first order of the new event', t_place('03', :'one', 20) ->> 'number', '1');
select count(t_place('1' || n, :'one', 20)) from generate_series(1, 4) n;
select t_eq('five unpaid from one email is enough', t_place('20', :'one', 20) ->> 'error', 'busy');
reset role;
select t_eq('switches exist and default to on', (select orders from bell_notification_preferences where photographer_id = '00000000-0000-0000-0000-0000000000a1' limit 1) is distinct from false, true);

-- tips
create function t_tip(p_key text, p_items text, p_total numeric, p_tip numeric, p_name text default null, p_email text default null) returns json language sql as
  $$select place_order('docker-cap-co-2', ('00000000-0000-0000-0000-0000000001' || p_key)::uuid, p_name, p_email, 'cash', p_items::jsonb, p_total, p_tip)$$;
grant execute on function t_tip to anon;
set role anon;
select t_eq('tips are off at first', (get_order_page('docker-cap-co-2') ->> 'tips') is null, true);
select t_eq('no tip while they are off', t_tip('01', '[]', 5, 5) ->> 'error', 'changed');
reset role;
select t_eq('tip amounts are checked', t_try('update order_pages set tip_amounts = array[0, 5, 10]'), 'check');
select t_eq('three amounts', t_try('update order_pages set tip_amounts = array[5, 10]'), 'check');
update order_pages set tips_on = true;
select next_number as before from order_events where name = 'Next con' \gset
set role anon;
select t_eq('page offers tips', (get_order_page('docker-cap-co-2') -> 'tips' ->> 'text'), 'Thanks for supporting our work');
select t_eq('negative tip', t_tip('01', '[]', -5, -5) ->> 'error', 'changed');
select t_eq('fractions of a cent', t_tip('01', '[]', 5.005, 5.005) ->> 'error', 'changed');
select t_eq('too much', t_tip('01', '[]', 1001, 1001) ->> 'error', 'changed');
select t_eq('tip must match the total', t_tip('01', '[]', 9, 5) ->> 'error', 'changed');
select t_eq('nothing at all', t_tip('01', '[]', 0, 0) ->> 'error', 'empty');
select t_tip('01', '[]', 5, 5) ->> 'token' as tiptok \gset
select t_eq('a tip alone has no number', (get_order(:'tiptok') ->> 'number') is null, true);
select t_eq('and shows the amount', get_order(:'tiptok') ->> 'total', '5.00');
select t_eq('same tap is the same tip', t_tip('01', '[]', 5, 5) ->> 'token', :'tiptok');
select t_eq('second tip, with a name', t_tip('02', '[]', 7.50, 7.50, 'Lee') ->> 'error', null);
select t_eq('an order with a tip still needs a name', t_tip('03', :'one', 25, 5, '', 'lee@example.com') ->> 'error', 'name');
select t_eq('and an email', t_tip('03', :'one', 25, 5, 'Lee') ->> 'error', 'email');
select t_eq('order with a tip gets the next number', t_tip('03', :'one', 25, 5, 'Lee', 'lee@example.com') ->> 'number', :'before');
reset role;
select t_eq('tips alone share one client', (select count(*) from clients where first_name = 'Booth' and last_name = 'Tip'), 1::bigint);
select t_eq('both tips are on it', (select count(*) from invoices i join clients c on c.id = i.client_id where c.first_name = 'Booth'), 2::bigint);
select t_eq('three tip lines, none taxed', (select count(*) from invoice_line_items where title = 'Tip' and not taxable and catalog_item_id is null), 3::bigint);
select t_eq('notification says it is a tip', (select count(*) from notifications where title in ('New tip', 'Tip from Lee')), 2::bigint);

-- deleting an event (201)
select event_id as busy from order_pages where photographer_id = '00000000-0000-0000-0000-0000000000a1' \gset
select event_id as theirs from order_pages where photographer_id = '00000000-0000-0000-0000-0000000000a2' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select start_order_event('By accident') as oops \gset
select t_eq('an event with orders stays', delete_order_event(:'busy', null), false);
select t_eq('the one in use needs another', delete_order_event(:'oops', null), false);
select t_eq('not itself', delete_order_event(:'oops', :'oops'), false);
select t_eq('not someone else''s', delete_order_event(:'oops', :'theirs'), false);
select t_eq('someone else''s event stays', delete_order_event(:'theirs', null), false);
select t_eq('an empty event goes', delete_order_event(:'oops', :'busy'), true);
select t_eq('and the page is back on the other one', (select event_id from order_pages), :'busy'::uuid);
select t_eq('no delete around it', t_try('delete from order_events'), 'denied');
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t_eq('customers cannot delete', t_try(format('select delete_order_event(%L)', :'busy')), 'denied');
reset role;
delete from photographers where id = '00000000-0000-0000-0000-0000000000a1';
select t_eq('deleting the account removes it all', (select count(*) from order_events where photographer_id = '00000000-0000-0000-0000-0000000000a1') + (select count(*) from invoice_orders), 0::bigint);
