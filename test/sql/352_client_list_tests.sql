-- Behaviour tests for 202 (client list). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon;

-- Made by hand on the live database.
create table if not exists gallery_clients (gallery_id uuid, client_id uuid);
create table contracts (id uuid primary key default gen_random_uuid(), client_id uuid);
grant select on gallery_clients, contracts to authenticated;
create or replace function public.fv_escape_html(p text) returns text language sql immutable as $f$ select coalesce(p, '') $f$;
\i sql/202_client_list.sql
\i sql/202_client_list.sql

\set me '00000000-0000-0000-0000-0000000000a1'
\set other '00000000-0000-0000-0000-0000000000a2'
insert into photographers (id) values (:'me'), (:'other') on conflict do nothing;
update photographers set business_name = 'Docker Cap', payment_links = '{"venmo":"https://venmo.com/dockercap"}' where id = :'me';
insert into invoice_catalog_items (id, photographer_id, name, default_unit_price, taxable_default) values ('00000000-0000-0000-0000-0000000000c1', :'me', 'One edit', 10, false);
insert into clients (id, photographer_id, first_name, last_name, email, created_at) values
  ('00000000-0000-0000-0000-0000000000b1', :'me', 'Jamie', 'Rivera', 'jamie@example.com', now() - interval '1 year'),
  ('00000000-0000-0000-0000-0000000000b2', :'other', 'Not', 'Yours', 'no@example.com', now());

set role authenticated;
select set_config('request.jwt.claim.sub', :'me', false);
select t_eq('the order page opens', (open_order_page()).slug, 'docker-cap');
insert into order_page_items (id, catalog_item_id, choices, sort_order) values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '[]', 1);
update order_pages set is_open = true;
reset role;
-- Each order in its own transaction, as on the live site.
select t_eq('a stranger orders', place_order('docker-cap', gen_random_uuid(), 'Chris Doyle', 'chris@example.com', 'venmo', '[{"id":"00000000-0000-0000-0000-0000000000d1","qty":2}]', 20, 0) ->> 'error', null);
select t_eq('a client orders', place_order('docker-cap', gen_random_uuid(), 'Jamie R', 'jamie@example.com', 'venmo', '[{"id":"00000000-0000-0000-0000-0000000000d1","qty":1}]', 10, 0) ->> 'error', null);
select id as chris from clients where email = 'chris@example.com' \gset
\set jamie '00000000-0000-0000-0000-0000000000b1'

create function t_row(p_id uuid) returns jsonb language sql as $$select e from jsonb_array_elements(get_client_list('2027-01-02')) e where e ->> 'id' = p_id::text$$;
grant execute on function t_row(uuid) to authenticated;
set role authenticated;
select t_eq('only their own clients', jsonb_array_length(get_client_list('2027-01-02')), 2);
select t_eq('someone who only ordered is a booth buyer', t_row(:'chris') ->> 'booth', 'true');
select t_eq('with the event', t_row(:'chris') ->> 'event', 'My first event');
select t_eq('and what they owe', (t_row(:'chris') ->> 'owes')::numeric, 20::numeric);
select t_eq('someone who was a client before is not', t_row(:'jamie') ->> 'booth', 'false');
reset role;
insert into invoice_payments (invoice_id, amount, paid_date, method) select id, 20, current_date, 'venmo' from invoices where client_id = :'chris';
set role authenticated;
select t_eq('paid: nothing owed', (t_row(:'chris') ->> 'owes')::numeric, 0::numeric);
select t_eq('and spent', (t_row(:'chris') ->> 'spent')::numeric, 20::numeric);
update clients set moved_to_clients = true where id = :'chris';
select t_eq('moved by hand', t_row(:'chris') ->> 'booth', 'false');
update clients set moved_to_clients = false where id = :'chris';
reset role;

-- Anything else makes them a client.
begin; insert into contracts (client_id) values (:'chris'); set local role authenticated; select t_eq('a contract', t_row(:'chris') ->> 'booth', 'false'); rollback;
begin; insert into invoices (photographer_id, client_id, status) values (:'me', :'chris', 'draft'); set local role authenticated; select t_eq('a normal invoice', t_row(:'chris') ->> 'booth', 'false'); rollback;
begin; insert into galleries (id, photographer_id) values ('00000000-0000-0000-0000-0000000000e1', :'me'); insert into gallery_clients values ('00000000-0000-0000-0000-0000000000e1', :'chris'); set local role authenticated; select t_eq('a gallery', t_row(:'chris') ->> 'booth', 'false'); select t_eq('which counts', t_row(:'chris') ->> 'galleries', '1'); rollback;
insert into sessions (photographer_id, client_id, name, status, session_date) values
  (:'me', :'jamie', 'Later', 'booked', '2027-03-01'), (:'me', :'jamie', 'Next', 'booked', '2027-01-02'), (:'me', :'jamie', 'Before', 'delivered', '2026-12-01'), (:'me', :'jamie', 'Called off', 'archived', '2027-01-03');
set role authenticated;
select t_eq('the next session, today included', t_row(:'jamie') -> 'next' ->> 'name', 'Next');
select t_eq('the last one, not the one that was called off', t_row(:'jamie') -> 'last' ->> 'name', 'Before');
select set_config('request.jwt.claim.sub', :'other', false);
select t_eq('another studio sees its own', get_client_list('2027-01-02') -> 0 ->> 'id', '00000000-0000-0000-0000-0000000000b2');
set role anon;
do $$ begin perform get_client_list('2027-01-02'); raise exception 'FAIL anon can read'; exception when insufficient_privilege then null; end $$;
