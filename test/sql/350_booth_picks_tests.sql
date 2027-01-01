-- Behaviour tests for 197 (codes for picked photos). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon;

-- Columns the live tables have and the stub doesn't.
alter table questionnaire_templates add column if not exists header_text text, add column if not exists require_agreement boolean default false,
  add column if not exists agreement_label text, add column if not exists confirmation_message text,
  add column if not exists collect_email boolean default false, add column if not exists collect_name boolean default false,
  add column if not exists redirect_url text, add column if not exists redirect_label text,
  add column if not exists redirect_auto boolean not null default false, add column if not exists redirect_delay_seconds int not null default 5,
  add column if not exists cover_image_r2_key text, add column if not exists cover_focus_x numeric, add column if not exists cover_focus_y numeric;
alter table sessions add column if not exists description text;
create table if not exists questionnaire_questions (id uuid primary key default gen_random_uuid(), template_id uuid, type text, label text, options jsonb, required boolean, sort_order int);

\set me '''00000000-0000-0000-0000-0000000000a1'''
insert into photographers (id, display_name) values (:me, 'Me'), ('00000000-0000-0000-0000-0000000000a2', 'Other') on conflict (id) do update set display_name = excluded.display_name;
insert into sessions (id, photographer_id, name, submit_token) values ('00000000-0000-0000-0000-0000000000b1', :me, 'Con', null), ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'Theirs', 'x');
insert into questionnaire_templates (id, photographer_id, name, ask_under_18, require_agreement) values ('00000000-0000-0000-0000-0000000000c1', :me, 'Release', true, true);
insert into questionnaire_questions (id, template_id, type, label, required, sort_order) values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'short_text', 'Credit', true, 1);
insert into order_events (id, photographer_id, name) values ('00000000-0000-0000-0000-0000000000e1', :me, 'Con');
insert into order_pages (photographer_id, slug, is_open, event_id, tips_on) values (:me, 'me', true, '00000000-0000-0000-0000-0000000000e1', true);
insert into invoice_catalog_items (id, photographer_id, name, default_unit_price, taxable_default) values
  ('00000000-0000-0000-0000-0000000000f1', :me, 'One more', 10, false), ('00000000-0000-0000-0000-0000000000f2', :me, 'Three more', 15, false), ('00000000-0000-0000-0000-0000000000f3', :me, 'Cap', 30, false);
insert into order_page_items (id, photographer_id, catalog_item_id, deal_item_id, deal_qty) values
  ('10000000-0000-0000-0000-000000000001', :me, '00000000-0000-0000-0000-0000000000f1', null, null),
  ('10000000-0000-0000-0000-000000000002', :me, '00000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-000000000001', 3),
  ('10000000-0000-0000-0000-000000000003', :me, '00000000-0000-0000-0000-0000000000f3', null, null);

create function t_save(p_id text, p_n int, p_as text default 'a1', p_session text default 'b1', p_extra boolean default true, p_free int default 1, p_more jsonb default '{}') returns json language plpgsql as $$
declare v json;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p_as, true), set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_as)::text, true);
  select save_booth_picks(('20000000-0000-0000-0000-0000000000' || p_id)::uuid, ('00000000-0000-0000-0000-0000000000' || p_session)::uuid, '00000000-0000-0000-0000-0000000000c1', p_free,
    case when p_extra then '10000000-0000-0000-0000-000000000001'::uuid end,
    (select jsonb_agg(jsonb_build_object('id', 'P' || i, 'n', i, 'name', 'IMG_' || i || '.CR3') || p_more) from generate_series(1, p_n) i),
    (select jsonb_object_agg('P' || i, 'abcd') from generate_series(1, p_n) i)) into v;
  return v;
exception when others then return json_build_object('failed', sqlerrm);
end $$;
create function t_done(p_id text, p_kept jsonb, p_items jsonb, p_total numeric, p_form jsonb default '{}', p_tip numeric default 0) returns text language plpgsql as $$
declare v json; v_token text;
begin
  select token into v_token from booth_picks where id = ('20000000-0000-0000-0000-0000000000' || p_id)::uuid;
  v := finish_booth_picks(v_token, gen_random_uuid(), p_kept, '{"name":"Jamie Rivera","email":"Jamie@Example.com","agreed":true,"under_18":false,"answers":{"00000000-0000-0000-0000-0000000000d1":"@jamie"}}'::jsonb || p_form, 'cash', p_items, p_total, p_tip);
  return coalesce(v ->> 'error', case when v ->> 'order_token' is not null then 'ordered' else 'done' end);
end $$;
\set one '''[{"id":"10000000-0000-0000-0000-000000000001","qty":1}]'''
\set three '''[{"id":"10000000-0000-0000-0000-000000000002","qty":1}]'''

select t_eq('saved with a code', length(t_save('01', 4) ->> 'code'), 4);
select t_eq('the session got its link', (select submit_token is not null from sessions where id = '00000000-0000-0000-0000-0000000000b1'), true);
select t_eq('someone else''s session', t_save('02', 1, 'a1', 'b2') ->> 'failed', 'That session no longer exists.');
select t_eq('someone else''s row', t_save('01', 1, 'a2', 'b2') ->> 'failed', 'Not found.');
select t_eq('changing keeps the code', (select code from booth_picks) = (t_save('01', 4) ->> 'code'), true);
select t_eq('copies follow', (select count(*) from booth_pick_images), 4::bigint);

select t_eq('codes are open', booth_codes_open('me'), true);
select t_eq('found by code, typed in any way', (select find_booth_picks('ME', ' ' || lower(left(code, 2)) || '-' || lower(right(code, 2))) ->> 'token' = token from booth_picks), true);
select t_eq('wrong code', find_booth_picks('me', '0000') ->> 'error', 'not_found');
insert into booth_code_misses select :me from generate_series(1, 40);
select t_eq('guessing stops', find_booth_picks('me', '0000') ->> 'error', 'busy');
delete from booth_code_misses;
select t_eq('shows the photos', json_array_length(get_booth_picks((select token from booth_picks)) -> 'photos'), 4);
select t_eq('with the form', get_booth_picks((select token from booth_picks)) #>> '{form,name}', 'Release');
select t_eq('unknown link', get_booth_picks('nope') is null, true);

select t_eq('extras must be paid', t_done('01', '["P1","P2","P3","P4"]', '[]', 0), 'changed');
select t_eq('one item is not enough for three', t_done('01', '["P1","P2","P3","P4"]', :one, 10), 'changed');
select t_eq('a photo that isn''t theirs', t_done('01', '["P1","P9"]', :one, 10), 'changed');
select t_eq('the same photo twice', t_done('01', '["P1","P1"]', '[]', 0), 'changed');
select t_eq('at least one photo', t_done('01', '[]', '[]', 0), 'changed');
select t_eq('needs the agreement', t_done('01', '["P1"]', '[]', 0, '{"agreed":false}'), 'agree');
select t_eq('needs the under-18 answer', t_done('01', '["P1"]', '[]', 0, '{"under_18":null}'), 'under_18');
select t_eq('needs required answers', t_done('01', '["P1"]', '[]', 0, '{"answers":{}}'), 'answers');
select t_eq('needs an email', t_done('01', '["P1"]', '[]', 0, '{"email":"x"}'), 'email');
select t_eq('a wrong total', t_done('01', '["P1","P2"]', :one, 9), 'changed');
select t_eq('nothing was saved by any of that', (select count(*) from session_submissions) + (select count(*) from invoices), 0::bigint);

select t_eq('three extras as a bundle', t_done('01', '["P1","P2","P3","P4"]', :three, 15), 'ordered');
select t_eq('order knows the photos', (select photos from invoice_orders), 'IMG_1, IMG_2, IMG_3, IMG_4');
select t_eq('form is linked to the client', (select s.email || ' ' || (s.client_id = i.client_id) || ' ' || s.agreed_to_terms || ' ' || s.under_18 from session_submissions s, invoices i), 'jamie@example.com true true false');
select t_eq('sent twice is once', t_done('01', '["P1"]', '[]', 0), 'ordered');
select t_eq('still one order', (select count(*) from invoices), 1::bigint);
select t_eq('the code no longer works', find_booth_picks('me', (select code from booth_picks)) ->> 'error', 'not_found');
select t_eq('later changes leave it alone', t_save('01', 2, p_more => '{"taken":"12:00"}') ->> 'done', 'true');
select t_eq('except for when photos were taken', (select jsonb_array_length(photos) || ' ' || coalesce(photos #>> '{0,taken}', '-') || ' ' || coalesce(photos #>> '{3,taken}', '-') from booth_picks), '4 12:00 -');

select t_save('03', 2) is not null as x \gset
select t_eq('free photo only', t_done('03', '["P2"]', '[]', 0, '{"email":"m@example.com"}'), 'done');
select t_eq('no invoice and no client', (select count(*) from invoices)::text || (select count(*) from clients where email = 'm@example.com'), '10');
select t_save('04', 5, p_extra => false) is not null as x \gset
select t_eq('everything free when extras aren''t sold', t_done('04', '["P1","P2","P3","P4","P5"]', '[]', 0), 'done');
select t_save('05', 1) is not null as x \gset
select t_eq('free photo and a tip', t_done('05', '["P1"]', '[]', 5, '{}', 5), 'ordered');
select t_eq('a tip makes no client of them', (select s.client_id is null from session_submissions s join booth_picks b on b.submission_id = s.id where b.id::text like '%05'), true);
update order_pages set is_open = false;
select t_save('06', 2) is not null as x \gset
select t_eq('order page off', t_done('06', '["P1","P2"]', :one, 10), 'closed');
select t_eq('a free photo still works then', t_done('06', '["P1"]', '[]', 0), 'done');

select t_save('07', 2) is not null as x \gset
update booth_picks set updated_at = now() - interval '25 hours' where id::text like '%07';
select t_eq('code is for one day', find_booth_picks('me', (select code from booth_picks where id::text like '%07')) ->> 'error', 'not_found');
update booth_picks set updated_at = now() - interval '8 days' where id::text like '%07' or id::text like '%01';
select t_eq('cleans up the copies', purge_booth_picks(), 4);
select t_eq('unfinished picks go, finished ones stay', (select string_agg(right(id::text, 2), ' ' order by id) from booth_picks), '01 03 04 05 06');

set role anon;
do $$ begin perform 1 from booth_picks; raise exception 'FAIL customers can read the picks'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from booth_pick_images; raise exception 'FAIL customers can read the copies'; exception when insufficient_privilege then null; end $$;
do $$ begin perform purge_booth_picks(); raise exception 'FAIL customers can purge'; exception when insufficient_privilege then null; end $$;
do $$ begin perform save_booth_picks(null, null, null, 1, null, '[]', '{}'); raise exception 'FAIL customers can save'; exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false) is not null and set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', false) is not null as x \gset
select t_eq('nobody else''s picks', (select count(*) from booth_picks) + (select count(*) from booth_pick_images), 0::bigint);
reset role;
