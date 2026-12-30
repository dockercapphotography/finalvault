-- Behaviour tests for 178 (locked galleries). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_fail(p_sql text, p_expect text) returns text language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_expect || '%' then return 'ok'; end if;
    raise exception 'FAIL: % -> wrong error: %', p_sql, sqlerrm;
  end;
  raise exception 'FAIL: expected error "%" but succeeded: %', p_expect, p_sql;
end $$;
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_fail(text, text), t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;
create table t_state (k text primary key, v text);
grant all on t_state to authenticated, anon, service_role;

-- Columns the live galleries table has and the stub does not (checked Dec 30).
alter table galleries add column if not exists client_name text;
alter table galleries add column if not exists event_date date;
alter table galleries add column if not exists created_at timestamptz default now();
alter table galleries add column if not exists updated_at timestamptz default now();

-- Row rules like live (the stub has none): a photographer sees their own galleries and what hangs off them.
alter table galleries enable row level security;
alter table gallery_images enable row level security;
alter table gallery_sets enable row level security;
alter table gallery_favorites enable row level security;
alter table gallery_selections enable row level security;
create policy "own galleries" on galleries for all to public using ((select auth.uid()) = photographer_id);
create policy "own images" on gallery_images for all to public
  using (gallery_id in (select id from galleries where photographer_id = (select auth.uid())));
create policy "own sets" on gallery_sets for all to public
  using (gallery_id in (select id from galleries where photographer_id = (select auth.uid())));
create policy "own favorites" on gallery_favorites for all to public
  using (gallery_id in (select id from galleries where photographer_id = (select auth.uid())));
create policy "own selections" on gallery_selections for all to public
  using (gallery_id in (select id from galleries where photographer_id = (select auth.uid())));

insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob');
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'bob@example.com');
insert into galleries (id, photographer_id, title, client_name, share_token, require_password, plain_password, cover_r2_key) values
  ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann open',    'Open Client', 'tok-open',   false, null,     null),
  ('91000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Ann private', 'Private Client', 'tok-secret', true, 'hunter2', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/covers/private.webp'),
  ('92000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bob gallery', null, 'tok-bob', false, null, null);
insert into gallery_images (id, gallery_id, preview_r2_key, original_r2_key) values
  ('a2000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000001/preview/o1.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000001/original/o1.jpg'),
  ('a2000000-0000-0000-0000-000000000002', '91000000-0000-0000-0000-000000000002', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/preview/p1.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'),
  ('a2000000-0000-0000-0000-000000000003', '91000000-0000-0000-0000-000000000002', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/preview/p2.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p2.jpg'),
  ('b2000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/galleries/92000000-0000-0000-0000-000000000001/preview/b1.webp', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/galleries/92000000-0000-0000-0000-000000000001/original/b1.jpg');
insert into gallery_sets (gallery_id, name) values
  ('91000000-0000-0000-0000-000000000001', 'Set open'), ('91000000-0000-0000-0000-000000000002', 'Set private');
insert into gallery_favorites (gallery_id, image_id) values ('91000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002');
insert into gallery_selections (gallery_id, image_ids) values ('91000000-0000-0000-0000-000000000002', array['a2000000-0000-0000-0000-000000000002']::uuid[]);

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);

\echo '── before any PIN'
select t_fail($$select set_gallery_locked('91000000-0000-0000-0000-000000000002', true)$$, 'Set a PIN first');
select t_eq('Ann sees both of her galleries', (select count(*) from galleries), 2::bigint);

\echo '── locking'
insert into t_state select 'tok', set_pose_pin('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select set_gallery_locked('91000000-0000-0000-0000-000000000002', true);
select t_eq('flag is set', (select is_locked from galleries where id = '91000000-0000-0000-0000-000000000002'), true);
update galleries set is_locked = false where id = '91000000-0000-0000-0000-000000000002';
select t_eq('the flag cannot be edited directly', (select is_locked from galleries where id = '91000000-0000-0000-0000-000000000002'), true);
select t_eq('status counts locked galleries', (pose_pin_status() ->> 'locked_galleries')::int, 1);
select t_eq('while unlocked Ann still sees everything', (select count(*) from gallery_images), 3::bigint);
select t_fail($$select set_gallery_locked('92000000-0000-0000-0000-000000000001', true)$$, 'Gallery not found');
insert into galleries (id, photographer_id, title, is_locked) values ('91000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001', 'New', true);
select t_eq('a new gallery cannot be created locked', (select is_locked from galleries where id = '91000000-0000-0000-0000-000000000009'), false);
delete from galleries where id = '91000000-0000-0000-0000-000000000009';

\echo '── locked and no unlock: hidden'
select set_config('request.headers', '{}', false);
select t_eq('only the open gallery shows', (select count(*) from galleries), 1::bigint);
select t_eq('direct fetch of the locked one finds nothing', (select count(*) from galleries where id = '91000000-0000-0000-0000-000000000002'), 0::bigint);
select t_eq('its share link and password are not readable', (select count(*) from galleries where plain_password is not null), 0::bigint);
select t_eq('its photos are hidden', (select count(*) from gallery_images where gallery_id = '91000000-0000-0000-0000-000000000002'), 0::bigint);
select t_eq('the open gallery photos show', (select count(*) from gallery_images), 1::bigint);
select t_eq('its sets are hidden', (select count(*) from gallery_sets where gallery_id = '91000000-0000-0000-0000-000000000002'), 0::bigint);
select t_eq('its favorites are hidden', (select count(*) from gallery_favorites), 0::bigint);
select t_eq('its selections are hidden', (select count(*) from gallery_selections), 0::bigint);
update galleries set title = 'hacked' where id = '91000000-0000-0000-0000-000000000002';
delete from galleries where id = '91000000-0000-0000-0000-000000000002';
delete from gallery_images where gallery_id = '91000000-0000-0000-0000-000000000002';
select t_fail($$insert into gallery_images (gallery_id, preview_r2_key) values ('91000000-0000-0000-0000-000000000002', 'x')$$, 'row-level security');
select t_eq('the stub list shows the locked card', (select count(*) from list_locked_galleries()), 1::bigint);
select t_eq('the stub has the title', (select title from list_locked_galleries()), 'Ann private');
select t_eq('the stub has no link or codes', (select count(*) from jsonb_object_keys(to_jsonb((select l from list_locked_galleries() l limit 1))) k where k in ('share_token', 'plain_password', 'plain_download_pin', 'cover_r2_key')), 0::bigint);
select t_fail($$select set_gallery_locked('91000000-0000-0000-0000-000000000002', false)$$, 'Unlock first');
reset role;
select t_eq('nothing changed underneath: title', (select title from galleries where id = '91000000-0000-0000-0000-000000000002'), 'Ann private');
select t_eq('nothing changed underneath: still there', (select count(*) from galleries where id = '91000000-0000-0000-0000-000000000002'), 1::bigint);
select t_eq('nothing changed underneath: photos', (select count(*) from gallery_images where gallery_id = '91000000-0000-0000-0000-000000000002'), 2::bigint);

\echo '── with the unlock'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select t_eq('both galleries show', (select count(*) from galleries), 2::bigint);
select t_eq('the locked photos show', (select count(*) from gallery_images where gallery_id = '91000000-0000-0000-0000-000000000002'), 2::bigint);
select t_eq('favorites show', (select count(*) from gallery_favorites), 1::bigint);
update galleries set title = 'Ann private v2' where id = '91000000-0000-0000-0000-000000000002';
select t_eq('edits work', (select title from galleries where id = '91000000-0000-0000-0000-000000000002'), 'Ann private v2');
select lock_poses();
select set_config('request.headers', '{}', false);
select t_eq('Lock now hides it again', (select count(*) from galleries), 1::bigint);

\echo '── other people'
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('Bob sees his own gallery', (select count(*) from galleries), 1::bigint);
select t_eq('Bob has no locked galleries', (select count(*) from list_locked_galleries()), 0::bigint);
select t_fail($$select set_gallery_locked('91000000-0000-0000-0000-000000000002', true)$$, 'Gallery not found');
reset role;
set role anon;
select t_fail($$select set_gallery_locked('91000000-0000-0000-0000-000000000002', true)$$, 'permission denied');
select t_fail($$select * from list_locked_galleries()$$, 'permission denied');
select t_fail($$select fv_hidden_gallery_ids()$$, 'permission denied');
reset role;

\echo '── what the image worker asks'
set role service_role;
insert into t_state select 'tok2', fv_issue_unlock('aaaaaaaa-0000-0000-0000-000000000001') ->> 'token';
select t_eq('a locked gallery file, no token: denied', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'], null), 'denied');
select t_eq('same file, valid token: unlocked', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'], (select v from t_state where k = 'tok2')), 'unlocked');
select t_eq('same file, wrong token: denied', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'], 'nope'), 'denied');
select t_eq('an open gallery file: open', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000001/original/o1.jpg'], null), 'open');
select t_eq('the cover file of a locked gallery: denied', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/covers/private.webp'], null), 'denied');
select t_eq('a locked gallery by id: denied', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', array['91000000-0000-0000-0000-000000000002']::uuid[], null, null), 'denied');
select t_eq('one locked file among open ones: denied', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000001/original/o1.jpg', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'], null), 'denied');
select t_eq('other files (poses, logos): open', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/x.webp'], null), 'open');
select t_eq('nothing asked: open', gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, null, null), 'open');
select t_eq('another photographer is not blocked by Ann''s lock', gallery_lock_access('bbbbbbbb-0000-0000-0000-000000000001', null, array['photographers/aaaaaaaa-0000-0000-0000-000000000001/galleries/91000000-0000-0000-0000-000000000002/original/p1.jpg'], null), 'open');
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$select gallery_lock_access('aaaaaaaa-0000-0000-0000-000000000001', null, null, null)$$, 'permission denied');
reset role;

\echo '── removing the PIN opens the galleries for good'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
select t_eq('wrong PIN does not remove it', remove_pose_pin('000000') ->> 'error', 'wrong_pin');
select t_eq('the right PIN removes it', (remove_pose_pin('135790') ->> 'ok')::boolean, true);
select t_eq('and says how many galleries it opened', (select count(*) from galleries), 2::bigint);
reset role;
select t_eq('no gallery is locked any more', (select count(*) from galleries where is_locked), 0::bigint);
