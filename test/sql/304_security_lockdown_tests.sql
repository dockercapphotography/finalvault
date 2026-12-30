-- Behaviour tests for 135 + 136 (Dec 14 security lockdown). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
create or replace function t_fail(p_label text, p_sql text, p_like text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FAIL %: no error', p_label;
exception when others then
  if sqlerrm like 'FAIL %' then raise; end if;
  if sqlerrm not ilike '%' || p_like || '%' then raise exception 'FAIL %: error "%" does not mention "%"', p_label, sqlerrm, p_like; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;
grant execute on function t_fail(text, text, text) to authenticated, anon, service_role;

\echo '── grants'
select t_eq('anon holds no table privileges except the public-page ones',
  (select coalesce(json_agg(distinct table_name order by table_name), '[]'::json)::text from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  '[]');
select t_eq('anon column reads left: gallery id/owner and the public profile',
  (select json_agg(table_name || '.' || column_name order by table_name, column_name)::text from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'anon'),
  '["galleries.id", "galleries.photographer_id", "photographers.avatar_r2_key", "photographers.business_name", "photographers.display_name", "photographers.id", "photographers.logo_dark_r2_key", "photographers.logo_r2_key"]');
select t_eq('signed-in users hold no TRUNCATE / TRIGGER / REFERENCES',
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), 0::bigint);
select t_eq('read-only objects stay read-only (137)',
  (select coalesce(json_agg(table_name || ':' || privilege_type order by table_name, privilege_type), '[]')::text
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and ((table_name in ('gallery_activity_feed', 'invoice_schedule_status', 'invoice_template_items_resolved',
                           'invoice_totals', 'session_invoice_status', 'invoice_email_log', 'ai_usage_log', 'photographer_domains')
            and privilege_type in ('INSERT', 'UPDATE', 'DELETE'))
        or (table_name in ('shot_list_viewers', 'shot_list_favorites') and privilege_type in ('INSERT', 'UPDATE'))
        or (table_name = 'shot_list_comments' and privilege_type = 'DELETE'))),
  '[]');
select t_eq('photographers can still reply to and hide comments',
  has_table_privilege('authenticated', 'public.shot_list_comments', 'select, insert, update'), true);
select t_eq('photographers can still remove visitors and favorites',
  has_table_privilege('authenticated', 'public.shot_list_viewers', 'select, delete')
  and has_table_privilege('authenticated', 'public.shot_list_favorites', 'select, delete'), true);
select t_eq('signed-in users keep their normal access', has_table_privilege('authenticated', 'public.clients', 'select, insert, update, delete'), true);
select t_eq('service role untouched', has_table_privilege('service_role', 'public.clients', 'truncate'), true);
select t_eq('no trigger function is callable from outside',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
select t_eq('signed-out visitors can''t delete folders', has_function_privilege('anon', 'public.delete_folder_tree(uuid)', 'execute'), false);
select t_eq('photographers still can', has_function_privilege('authenticated', 'public.delete_folder_tree(uuid)', 'execute'), true);
select t_eq('public token RPCs stay open', has_function_privilege('anon', 'public.get_shot_list_by_token(text, uuid, text)', 'execute'), true);
select t_eq('password check stays open', has_function_privilege('anon', 'public.gallery_password_matches(uuid, text)', 'execute'), true);

\echo '── defaults for new objects'
create table public.t_new_table (id int);
create function public.t_new_fn() returns int language sql as 'select 1';
select t_eq('a new table gives anon nothing', has_table_privilege('anon', 'public.t_new_table', 'select'), false);
select t_eq('a new table gives signed-in users no TRUNCATE', has_table_privilege('authenticated', 'public.t_new_table', 'truncate'), false);
select t_eq('a new function is closed to anon', has_function_privilege('anon', 'public.t_new_fn()', 'execute'), false);
select t_eq('a new function is open to signed-in users', has_function_privilege('authenticated', 'public.t_new_fn()', 'execute'), true);
drop table public.t_new_table;
drop function public.t_new_fn();

-- Ann and Bob, each with a folder holding a gallery.
insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann'), ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob');
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@example.com'), ('bbbbbbbb-0000-0000-0000-000000000001', 'bob@example.com');
insert into gallery_folders (id, photographer_id, name, path) values
  ('f1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'f1000000000000000000000000000001'),
  ('f2000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bob', 'f2000000000000000000000000000001');
insert into galleries (id, photographer_id, folder_id, title, share_token, require_password, plain_password, require_download_pin, plain_download_pin) values
  ('61000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Ann wedding', 'tok-ann', true, 'secret', true, '1234'),
  ('62000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001', 'Bob shoot', 'tok-bob', false, null, false, null);

\echo '── folders: owner only'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_fail('Bob can''t delete Ann''s folder', $$select delete_folder_tree('f1000000-0000-0000-0000-000000000001')$$, 'Folder not found');
select t_fail('Bob can''t count Ann''s folder', $$select get_folder_tree_counts('f1000000-0000-0000-0000-000000000001')$$, 'Folder not found');
select t_eq('Bob doesn''t get Ann''s email', get_gallery_photographer_email('61000000-0000-0000-0000-000000000001'), null);
reset role;
select t_eq('Ann''s gallery still there', (select count(*) from galleries where id = '61000000-0000-0000-0000-000000000001'), 1::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('Ann sees her own counts', get_folder_tree_counts('f1000000-0000-0000-0000-000000000001') ->> 'gallery_count', '1');
select t_eq('Ann gets her email in preview', get_gallery_photographer_email('61000000-0000-0000-0000-000000000001'), 'ann@example.com');
select t_eq('Ann deletes her own folder', delete_folder_tree('f1000000-0000-0000-0000-000000000001') ->> 'deleted_galleries', '1');
reset role;
reset request.jwt.claim.sub;
select t_eq('Bob''s gallery untouched', (select count(*) from galleries where id = '62000000-0000-0000-0000-000000000001'), 1::bigint);

\echo '── password and PIN guesses'
insert into galleries (id, photographer_id, title, share_token, require_password, plain_password, require_download_pin, plain_download_pin) values
  ('63000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann portraits', 'tok-ann2', true, 'secret', true, '1234');
set role anon;
select t_eq('right password', gallery_password_matches('63000000-0000-0000-0000-000000000001', 'secret'), true);
select t_eq('wrong password', gallery_password_matches('63000000-0000-0000-0000-000000000001', 'nope'), false);
select t_eq('content asks for the password', get_client_gallery_content('tok-ann2', 'nope') ->> 'password_required', 'true');
select t_eq('content with the right password', json_typeof(get_client_gallery_content('tok-ann2', 'secret') -> 'images'), 'array');
select t_eq('no password given is not a guess', get_client_gallery_content('tok-ann2', null) ->> 'too_many_attempts', null);
reset role;
select t_eq('two wrong guesses recorded', (select count(*) from gallery_access_failures where gallery_id = '63000000-0000-0000-0000-000000000001' and kind = 'password'), 2::bigint);
set role anon;
select gallery_password_matches('63000000-0000-0000-0000-000000000001', 'guess' || g) from generate_series(1, 18) g \g /dev/null
select t_fail('21st try refused, even the right one', $$select gallery_password_matches('63000000-0000-0000-0000-000000000001', 'secret')$$, 'Too many attempts');
select t_eq('content refuses too', get_client_gallery_content('tok-ann2', 'secret') ->> 'too_many_attempts', 'true');
select t_eq('the PIN has its own count', gallery_download_pin_matches('63000000-0000-0000-0000-000000000001', '1234'), true);
select t_eq('another gallery is unaffected', get_client_gallery_content('tok-bob', null) ->> 'password_required', null);
reset role;
update gallery_access_failures set created_at = now() - interval '20 minutes';
set role anon;
select t_eq('after 15 minutes it checks again', gallery_password_matches('63000000-0000-0000-0000-000000000001', 'secret'), true);
reset role;

\echo '── questionnaire submissions'
insert into questionnaire_templates (id, photographer_id, name) values
  ('9a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann form'),
  ('9b000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bob form');
insert into sessions (id, photographer_id, name, submit_token) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann session', 'form-ann');
set role anon;
select t_fail('a wrong link is refused', $$select submit_session_form('nope', '{"email":"x@example.com"}')$$, 'not valid');
select t_fail('another photographer''s questionnaire is refused',
  $$select submit_session_form('form-ann', '{"email":"x@example.com","questionnaire_id":"9b000000-0000-0000-0000-000000000001"}')$$, 'not valid');
select t_eq('a real submission goes in', submit_session_form('form-ann',
  '{"email":" emma@example.com ","answers":{"q1":"Blue"},"questions":[{"id":"q1"}],"agreed_to_terms":true,"questionnaire_id":"9a000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000000","client_id":"00000000-0000-0000-0000-000000000000"}') is not null, true);
select t_fail('direct inserts are closed (136)',
  $$insert into session_submissions (session_id, email) values ('51000000-0000-0000-0000-000000000001', 'x@example.com')$$, 'permission denied');
reset role;
select t_eq('it landed on the token''s session', (select session_id from session_submissions where email = 'emma@example.com'), '51000000-0000-0000-0000-000000000001'::uuid);
select t_eq('client_id from the form is ignored', (select client_id from session_submissions where email = 'emma@example.com'), null::uuid);
select t_eq('answers kept', (select answers ->> 'q1' from session_submissions where email = 'emma@example.com'), 'Blue');
select t_eq('agreed time set by the server', (select agreed_at is not null from session_submissions where email = 'emma@example.com'), true);
select t_eq('the old always-yes policy is gone (136)',
  (select count(*) from pg_policies where tablename = 'session_submissions' and policyname = 'public can submit to sessions'), 0::bigint);

\echo 'ALL 304 TESTS PASSED'
