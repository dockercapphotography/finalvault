-- Behaviour tests for 169 and 170 (portal sessions list, session links, pending inquiries). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
create or replace function t_fails(p_label text, p_sql text, p_expect text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_expect || '%' then return 'ok  ' || p_label; end if;
    raise exception 'FAIL %: wrong error: %', p_label, sqlerrm;
  end;
  raise exception 'FAIL %: it did not refuse', p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon;

-- Stubs for the parts of the live schema the portal function reads (same as the 250 file).
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
alter table clients add column portal_password_hash text, add column portal_password_attempts integer default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;
drop table if exists session_submissions, questionnaire_templates, gallery_images, gallery_sets, galleries, gallery_folders cascade;
alter table sessions drop column if exists submit_token;
alter table sessions add column submit_token text;
create table galleries (id uuid primary key, title text, event_name text, event_date date, share_token text, cover_r2_key text,
  cover_focus_x numeric, cover_focus_y numeric, is_active boolean, expires_at timestamptz, require_password boolean,
  plain_password text, require_download_pin boolean, plain_download_pin text);
create table gallery_clients (gallery_id uuid, client_id uuid);
create table gallery_viewers (gallery_id uuid, email text);
create table session_galleries (session_id uuid, gallery_id uuid);
create table contracts (id uuid, client_id uuid, session_id uuid, title text, status text, sign_token text, sent_at timestamptz, signed_at timestamptz,
  signed_name text, photographer_signed_at timestamptz, photographer_signed_name text, body_hash text, pdf_r2_key text);
create table session_questionnaires (session_id uuid, questionnaire_id uuid);
create table questionnaire_templates (id uuid, name text);
create table session_submissions (session_id uuid, questionnaire_id uuid, email text);

insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000001');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ava', 'M', 'ava@x.com', 'tok-ava'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ben', 'O', 'ben@x.com', 'tok-ben');
insert into sessions (id, photographer_id, client_id, name, status, session_date, start_time, end_time, location) values
  ('50000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Cosplay Meetup', 'booked', '2027-01-17', '10:00', '11:00', 'Riverside Park'),
  ('50000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Just asking', 'inquiry', '2027-02-01', null, null, null),
  ('50000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Anime Weekend', 'delivered', '2026-12-12', null, null, null),
  ('50000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'Ben shoot', 'booked', '2027-03-01', null, null, null),
  ('50000000-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'No date yet', 'booked', null, null, null, null);
insert into contracts (id, client_id, session_id, title, status) values
  ('c0000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Session agreement', 'sent'),
  ('c0000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', null, 'General terms', 'signed');
do $$
declare v uuid;
begin
  insert into invoices (photographer_id, client_id, session_id, status) values
    ('aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'draft') returning id into v;
  insert into invoice_line_items (invoice_id, title, unit_price) values (v, 'Shoot', 150);
  update invoices set status = 'sent' where id = v;
  insert into invoices (photographer_id, client_id, status) values
    ('aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'draft') returning id into v;
  insert into invoice_line_items (invoice_id, title, unit_price) values (v, 'Prints', 40);
  update invoices set status = 'sent' where id = v;
end $$;

set role anon;
select get_client_portal_data('tok-ava', null)::jsonb as d \gset
reset role;

select t_eq('sessions: other clients are left out, inquiries are kept, 4 shown',
  jsonb_array_length(:'d'::jsonb -> 'sessions'), 4);
select t_eq('sessions: no-date first, then newest date first',
  (select string_agg(x ->> 'name', ',') from jsonb_array_elements(:'d'::jsonb -> 'sessions') x),
  'No date yet,Just asking,Cosplay Meetup,Anime Weekend');
select t_eq('sessions: an inquiry keeps its status so the portal can mark it pending',
  (select x ->> 'status' from jsonb_array_elements(:'d'::jsonb -> 'sessions') x where x ->> 'name' = 'Just asking'), 'inquiry');
select t_eq('sessions: place, times and status come through',
  (select x ->> 'location' || ' ' || (x ->> 'start_time') || ' ' || (x ->> 'status') || ' ' || (x ->> 'chat_enabled')
     from jsonb_array_elements(:'d'::jsonb -> 'sessions') x where x ->> 'name' = 'Cosplay Meetup'),
  'Riverside Park 10:00:00 booked true');
select t_eq('contracts: carry their session',
  (select x ->> 'session_id' from jsonb_array_elements(:'d'::jsonb -> 'contracts') x where x ->> 'title' = 'Session agreement'),
  '50000000-0000-0000-0000-000000000001');
select t_eq('contracts: none stays null',
  (select (x -> 'session_id') = 'null'::jsonb from jsonb_array_elements(:'d'::jsonb -> 'contracts') x where x ->> 'title' = 'General terms'), true);
select t_eq('invoices: carry their session, or null',
  (select string_agg(coalesce(x ->> 'session_id', 'none'), ',' order by x ->> 'session_id' nulls last) from jsonb_array_elements(:'d'::jsonb -> 'invoices') x),
  '50000000-0000-0000-0000-000000000001,none');

set role anon;
select t_eq('another client sees only their own session',
  (select string_agg(x ->> 'name', ',') from jsonb_array_elements(get_client_portal_data('tok-ben', null)::jsonb -> 'sessions') x), 'Ben shoot');
select t_eq('a wrong token still gets nothing', get_client_portal_data('nope', null) is null, true);
reset role;

select 'all 169 checks passed';
