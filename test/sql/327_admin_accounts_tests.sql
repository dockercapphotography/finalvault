-- Behaviour tests for 167 (admin account controls). Fresh copy, as postgres.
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

grant execute on function t_eq(text, anyelement, anyelement), t_fails(text, text, text) to anon, authenticated, service_role;

-- The test copy of the schema is a stub. Add what the live database has and the stub lacks
-- (sign-in columns, and the delete rules found by the live check on Dec 29).
alter table auth.users add column if not exists created_at timestamptz default now(),
  add column if not exists last_sign_in_at timestamptz,
  add column if not exists email_confirmed_at timestamptz,
  add column if not exists banned_until timestamptz;
grant select on auth.users to service_role;  -- test only: lets the checks below read it
alter table photographers add constraint photographers_id_fkey foreign key (id) references auth.users(id) on delete cascade;
alter table signup_pages add constraint signup_pages_photographer_id_fkey foreign key (photographer_id) references auth.users(id);
alter table gallery_folders add constraint gallery_folders_parent_id_fkey foreign key (parent_id) references gallery_folders(id) on delete restrict;

-- A: Ada (admin, the caller). B: Bo, a real account with data, disabled. S: spam, disabled and empty.
-- L: Lee, live (not disabled). X: Xia, another admin, disabled.
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at, banned_until) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'ada@example.com', now(), now(), null),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'Bo@Example.com', now(), now(), now() + interval '100 years'),
  ('55555555-0000-0000-0000-000000000005', 'spam@example.net', now(), null, now() + interval '100 years'),
  ('11111111-0000-0000-0000-00000000000c', 'lee@example.com', null, null, null),
  ('22222222-0000-0000-0000-00000000000d', 'xia@example.com', now(), now(), now() + interval '100 years');
insert into photographers (id, display_name, is_admin) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'Ada', true),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'Bo', false),
  ('55555555-0000-0000-0000-000000000005', 'Spam', false),
  ('11111111-0000-0000-0000-00000000000c', 'Lee', false),
  ('22222222-0000-0000-0000-00000000000d', 'Xia', true);

-- Bo's data, including the three things that refuse a delete
insert into clients (id, photographer_id, first_name) values
  ('c1000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Cy');
insert into sessions (id, photographer_id, client_id, name) values
  ('51000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000001', 'Shoot');
insert into gallery_folders (id, photographer_id, parent_id, name) values
  ('f0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', null, 'Top'),
  ('f0000000-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-00000000000b', 'f0000000-0000-0000-0000-000000000001', 'Mid'),
  ('f0000000-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-00000000000b', 'f0000000-0000-0000-0000-000000000002', 'Deep');
insert into signup_pages (id, photographer_id, title) values
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Book me');
insert into pose_library_images (id, photographer_id, r2_key) values
  ('a1000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b',
   'photographers/bbbbbbbb-0000-0000-0000-00000000000b/poses/library/p1.webp');
insert into session_shot_lists (id, session_id) values
  ('51aa0000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001');
insert into shot_list_items (shot_list_id, source, library_image_id) values
  ('51aa0000-0000-0000-0000-000000000001', 'library', 'a1000000-0000-0000-0000-000000000001');

-- the live rules really do refuse a plain delete (so the test is meaningful)
select t_fails('without the clean-up the delete is refused', $$delete from auth.users where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$$, 'violates foreign key');

-- ── list ────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-00000000000b', false);
select t_fails('a non-admin cannot list accounts', 'select * from admin_list_accounts()', 'Admins only');
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000a', false);
select t_eq('an admin sees every account', (select count(*) from admin_list_accounts()), 5::bigint);
select t_eq('list shows the email', (select email from admin_list_accounts() where id = '55555555-0000-0000-0000-000000000005'), 'spam@example.net');
select t_eq('list shows disabled accounts as disabled', (select banned_until > now() from admin_list_accounts() where id = '55555555-0000-0000-0000-000000000005'), true);
select t_eq('list shows live accounts as not disabled', (select banned_until is null from admin_list_accounts() where id = '11111111-0000-0000-0000-00000000000c'), true);
select t_eq('list shows confirmed state', (select email_confirmed from admin_list_accounts() where id = '11111111-0000-0000-0000-00000000000c'), false);
select t_eq('list counts clients and sessions', (select clients * 10 + sessions from admin_list_accounts() where id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 11::bigint);
reset role;
set role anon;
select t_fails('anon cannot list accounts', 'select * from admin_list_accounts()', 'permission denied');
reset role;

-- ── delete: who is allowed to run it ────────────────────────────────────
set role authenticated;
select t_fails('a signed-in user cannot call delete', $$select fv_admin_delete_account('55555555-0000-0000-0000-000000000005', 'spam@example.net', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'permission denied');
reset role;
set role service_role;

-- ── delete: refusals ────────────────────────────────────────────────────
select t_fails('you cannot delete yourself', $$select fv_admin_delete_account('aaaaaaaa-0000-0000-0000-00000000000a', 'ada@example.com', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'your own account');
select t_fails('an admin account cannot be deleted', $$select fv_admin_delete_account('22222222-0000-0000-0000-00000000000d', 'xia@example.com', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'Admin accounts');
select t_fails('an account that is not disabled cannot be deleted', $$select fv_admin_delete_account('11111111-0000-0000-0000-00000000000c', 'lee@example.com', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'Disable the account');
select t_fails('a wrong email is refused', $$select fv_admin_delete_account('55555555-0000-0000-0000-000000000005', 'other@example.net', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'does not match');
select t_fails('an empty email is refused', $$select fv_admin_delete_account('55555555-0000-0000-0000-000000000005', '', 'aaaaaaaa-0000-0000-0000-00000000000a')$$, 'does not match');
select t_eq('refused deletes changed nothing', (select count(*) from auth.users), 5::bigint);

-- ── delete: success ─────────────────────────────────────────────────────
select t_eq('an empty spam account is deleted', fv_admin_delete_account('55555555-0000-0000-0000-000000000005', ' SPAM@example.net ', 'aaaaaaaa-0000-0000-0000-00000000000a')->>'status', 'deleted');
select t_eq('...its profile went too', (select count(*) from photographers where id = '55555555-0000-0000-0000-000000000005'), 0::bigint);

select t_eq('a real account with nested folders, a signup page and shot lists is deleted',
  fv_admin_delete_account('bbbbbbbb-0000-0000-0000-00000000000b', 'bo@example.com', 'aaaaaaaa-0000-0000-0000-00000000000a')->>'status', 'deleted');
select t_eq('...sign-in account gone', (select count(*) from auth.users where id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...clients gone', (select count(*) from clients where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...sessions gone', (select count(*) from sessions where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...folders gone', (select count(*) from gallery_folders where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...signup page gone', (select count(*) from signup_pages where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...pose images gone', (select count(*) from pose_library_images where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 0::bigint);
select t_eq('...shot lists and items gone', (select count(*) from session_shot_lists) + (select count(*) from shot_list_items), 0::bigint);
select t_eq('other accounts are untouched', (select count(*) from auth.users), 3::bigint);

-- ── delete: already gone ────────────────────────────────────────────────
select t_eq('deleting an account that is already gone just says so', fv_admin_delete_account('bbbbbbbb-0000-0000-0000-00000000000b', 'bo@example.com', 'aaaaaaaa-0000-0000-0000-00000000000a')->>'status', 'gone');
reset role;
\echo ok  admin account tests done
