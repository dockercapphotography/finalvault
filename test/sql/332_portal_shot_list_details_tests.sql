-- Behaviour tests for 173 (pose names, notes and sections in the client portal). Fresh copy, as postgres.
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


-- Emma has favorited the two library poses and written two comments; someone else's pick and a deleted comment don't count.
insert into shot_list_viewers (id, shot_list_id, session_id, display_name, email) values
  ('e0000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001', 's-other', 'Other', 'other@example.com');
insert into shot_list_favorites (shot_list_id, item_id, viewer_id)
  select '5a000000-0000-0000-0000-000000000001', id, 'e0000000-0000-0000-0000-000000000001'
    from shot_list_items where shot_list_id = '5a000000-0000-0000-0000-000000000001' and source = 'library';
insert into shot_list_favorites (shot_list_id, item_id, viewer_id)
  select '5a000000-0000-0000-0000-000000000001', id, 'e0000000-0000-0000-0000-000000000002'
    from shot_list_items where shot_list_id = '5a000000-0000-0000-0000-000000000001' and library_image_id = '11111111-0000-0000-0000-000000000001';
insert into shot_list_comments (shot_list_id, viewer_id, body, deleted_at) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'one', null),
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'two', null),
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'gone', now()),
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 'theirs', null);
-- A list with no code and a viewer-less client: the poses still show.
insert into shot_list_items (shot_list_id, source, library_image_id) values
  ('5a000000-0000-0000-0000-000000000002', 'library', '11111111-0000-0000-0000-000000000002');


-- Emma is on the Engagement list. It has a section with one pose in it; the other pose has a note; one pose has comments.
insert into shot_list_sections (id, shot_list_id, title, sort_order) values
  ('5c000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'Portraits', 1),
  ('5c000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001', 'Details', 2);
update shot_list_items set section_id = '5c000000-0000-0000-0000-000000000001', sort_order = 2
 where shot_list_id = '5a000000-0000-0000-0000-000000000001' and library_image_id = '11111111-0000-0000-0000-000000000002';
update shot_list_items set note = 'By the window', sort_order = 1
 where shot_list_id = '5a000000-0000-0000-0000-000000000001' and library_image_id = '11111111-0000-0000-0000-000000000001';
insert into shot_list_comments (shot_list_id, item_id, viewer_id, body, deleted_at)
  select '5a000000-0000-0000-0000-000000000001', id, 'e0000000-0000-0000-0000-000000000001', c.b, c.d
    from shot_list_items, (values ('hi', null::timestamptz), ('there', null), ('removed', now())) as c(b, d)
   where shot_list_id = '5a000000-0000-0000-0000-000000000001' and library_image_id = '11111111-0000-0000-0000-000000000001';

set role anon;
select get_client_portal_data('tok-emma', null)::json -> 'shot_lists' as l \gset
select t_eq('sections come in order', (select string_agg(s ->> 'title', ',' order by ord) from json_array_elements(:'l'::json) x, json_array_elements(x -> 'sections') with ordinality as t(s, ord) where x ->> 'session_name' = 'Engagement'), 'Portraits,Details');
select t_eq('pose title, note and section', (select string_agg(coalesce(p ->> 'title', '') || '/' || coalesce(p ->> 'note', '-') || '/' || (p ->> 'section_id' is not null)::text, ';' order by ord) from json_array_elements(:'l'::json) x, json_array_elements(x -> 'poses') with ordinality as t(p, ord) where x ->> 'session_name' = 'Engagement'), '/-/false;Lean/By the window/false;Dip/-/true');
select t_eq('comment count per pose skips deleted', (select string_agg((p ->> 'comment_count'), ',' order by ord) from json_array_elements(:'l'::json) x, json_array_elements(x -> 'poses') with ordinality as t(p, ord) where x ->> 'session_name' = 'Engagement'), '0,2,0');
select t_eq('pose source tells library from client', (select string_agg(p ->> 'source', ',' order by ord) from json_array_elements(:'l'::json) x, json_array_elements(x -> 'poses') with ordinality as t(p, ord) where x ->> 'session_name' = 'Engagement'), 'client,library,library');
select t_eq('no code list has no sections', (select json_array_length(x -> 'sections') from json_array_elements(:'l'::json) x where x ->> 'session_name' = 'Wedding'), 0);
reset role;
-- A coded list the client hasn't joined shows no sections or poses.
delete from shot_list_comments where viewer_id = 'e0000000-0000-0000-0000-000000000001';
delete from shot_list_favorites where viewer_id = 'e0000000-0000-0000-0000-000000000001';
delete from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000001';
set role anon;
select get_client_portal_data('tok-emma', null)::json -> 'shot_lists' as l2 \gset
select t_eq('coded list, not joined: no sections or poses', (select json_array_length(x -> 'sections') + json_array_length(x -> 'poses') from json_array_elements(:'l2'::json) x where x ->> 'session_name' = 'Engagement'), 0);
reset role;
