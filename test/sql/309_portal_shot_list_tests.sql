-- Behaviour tests for 143 (shot lists in the client portal). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to anon;

-- The portal's other tables, as 250 sets them up.
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
alter table clients add column portal_password_hash text, add column portal_password_attempts integer default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;
-- This file models these tables its own way; drop the stub's versions (added for 135).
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

insert into photographers (id, display_name, business_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob', 'Bob Studio');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Stone', 'Emma@Example.com', 'tok-emma'),
  ('c1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ben', 'Lee', 'ben@example.com', 'tok-ben');
insert into sessions (id, photographer_id, client_id, name, type, session_date) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Engagement', 'Portrait', '2027-03-01'),
  ('51000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Wedding', 'Wedding', null),
  ('51000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Old shoot', 'Portrait', '2026-01-01'),
  ('51000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'Ben shoot', 'Portrait', '2027-01-01');
insert into pose_library_images (id, photographer_id, r2_key, title) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'Lean'),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/2.webp', 'Dip');
insert into session_shot_lists (id, session_id, share_token, intro_note, require_access_code, access_code, is_locked) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-eng', 'Pick 10', true, 'JFG578', false),
  ('5a000000-0000-0000-0000-000000000002', '51000000-0000-0000-0000-000000000002', 'tok-wed', null, false, 'UNUSED', true),
  ('5a000000-0000-0000-0000-000000000004', '51000000-0000-0000-0000-000000000004', 'tok-ben', null, false, null, false);
insert into session_shot_lists (id, session_id, share_token, is_active) values
  ('5a000000-0000-0000-0000-000000000003', '51000000-0000-0000-0000-000000000003', 'tok-old', false);
insert into shot_list_items (shot_list_id, source, library_image_id) values
  ('5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000001'),
  ('5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000002');
insert into shot_list_viewers (id, shot_list_id, session_id, display_name, email) values
  ('e0000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 's-emma', 'Emma', ' emma@example.com ');
insert into shot_list_items (shot_list_id, source, r2_key, file_size, status, uploaded_by_viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', 'client', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/lists/5a000000-0000-0000-0000-000000000001/a.webp', 1, 'approved', 'e0000000-0000-0000-0000-000000000001'),
  ('5a000000-0000-0000-0000-000000000001', 'client', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/lists/5a000000-0000-0000-0000-000000000001/b.webp', 1, 'pending', 'e0000000-0000-0000-0000-000000000001');

set role anon;
select get_client_portal_data('tok-emma', null)::json -> 'shot_lists' as l \gset
select t_eq('two lists with the link on', json_array_length(:'l'::json), 2);
select t_eq('undated session first, then by date', (select string_agg(x ->> 'session_name', ',') from json_array_elements(:'l'::json) x), 'Wedding,Engagement');
select t_eq('poses: library + approved client photos', (select (x ->> 'pose_count')::int from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Engagement'), 3);
select t_eq('code shown when required', (select x ->> 'access_code' from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Engagement'), 'JFG578');
select t_eq('code hidden when not required', (select x ->> 'access_code' from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Wedding'), null);
select t_eq('joined matches the email loosely', (select (x ->> 'joined')::bool from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Engagement'), true);
select t_eq('not joined elsewhere', (select (x ->> 'joined')::bool from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Wedding'), false);
select t_eq('locked flag and note', (select (x ->> 'is_locked') || '/' || coalesce(x ->> 'intro_note', '-') from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Wedding'), 'true/-');
select t_eq('token for the link', (select x ->> 'share_token' from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Engagement'), 'tok-eng');
select t_eq('another client sees only theirs', (select string_agg(x ->> 'share_token', ',') from json_array_elements(get_client_portal_data('tok-ben', null)::json -> 'shot_lists') x), 'tok-ben');
select t_eq('other keys still there', (select count(*) from json_object_keys(get_client_portal_data('tok-emma', null)::json) k where k in ('galleries', 'contracts', 'pending_questionnaires', 'invoices', 'client')), 5::bigint);
reset role;
update clients set portal_password_hash = extensions.crypt('pw', extensions.gen_salt('bf')) where id = 'c1000000-0000-0000-0000-000000000001';
set role anon;
select t_eq('password gate still hides them', (get_client_portal_data('tok-emma', null)::json -> 'shot_lists') is null, true);
select t_eq('right password shows them', json_array_length(get_client_portal_data('tok-emma', 'pw')::json -> 'shot_lists'), 2);
reset role;
