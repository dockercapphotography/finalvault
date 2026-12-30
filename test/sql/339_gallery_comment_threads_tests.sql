-- Behaviour tests for 180 (gallery comment threads). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;
create table t_state (k text primary key, v text);
grant all on t_state to authenticated, anon, service_role;

-- Tables and columns live has and the stub does not (checked Dec 30).
alter table galleries add column if not exists client_name text;
alter table galleries add column if not exists event_date date;
alter table galleries add column if not exists created_at timestamptz default now();
alter table galleries add column if not exists updated_at timestamptz default now();
alter table galleries add column if not exists is_active boolean default true;
alter table galleries add column if not exists expires_at timestamptz;
create table gallery_viewers (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references galleries(id) on delete cascade,
  session_id text not null default 's', display_name text, email text,
  created_at timestamptz default now(), last_seen_at timestamptz);
create table gallery_comments (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references galleries(id) on delete cascade,
  image_id uuid references gallery_images(id) on delete cascade,
  viewer_id uuid references gallery_viewers(id) on delete set null,
  photographer_id uuid references photographers(id) on delete set null,
  body text not null, created_at timestamptz default now(), deleted_at timestamptz,
  check ((viewer_id is not null and photographer_id is null) or (viewer_id is null and photographer_id is not null)));
create table gallery_clients (gallery_id uuid references galleries(id) on delete cascade, client_id uuid references clients(id) on delete cascade);
create function viewer_open_gallery_id(p_viewer_id uuid) returns uuid language sql stable security definer set search_path = public as $$
  select g.id from gallery_viewers v join galleries g on g.id = v.gallery_id
   where v.id = p_viewer_id and g.is_active = true and (g.expires_at is null or g.expires_at > now()) $$;
-- the trigger needs the table: run the (repeatable) migration again now it exists
\i sql/180_gallery_comment_threads.sql

insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann'), ('bbbbbbbb-0000-0000-0000-000000000002', 'Bob');
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@example.com'), ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.com');
insert into clients (id, photographer_id, first_name, last_name) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Casey', 'Client');
insert into galleries (id, photographer_id, title, client_name) values
  ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding', 'Casey'),
  ('91000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Boudoir', 'Dana'),
  ('91000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Quiet', 'Eli');
insert into gallery_clients values ('91000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001');
insert into gallery_images (id, gallery_id, preview_r2_key) values
  ('e1000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001', 'k1');
insert into gallery_viewers (id, gallery_id, display_name, email) values
  ('f1000000-0000-0000-0000-00000000000a', '91000000-0000-0000-0000-000000000001', 'Casey', 'casey@example.com'),
  ('f1000000-0000-0000-0000-00000000000b', '91000000-0000-0000-0000-000000000001', 'Other', 'other@example.com'),
  ('f1000000-0000-0000-0000-00000000000c', '91000000-0000-0000-0000-000000000002', 'Dana', 'dana@example.com');

-- 0: existing galleries count as read when the column is added, so set the marker back
update galleries set photographer_comments_read_at = '2020-01-01' where id in ('91000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000002');

insert into gallery_comments (gallery_id, image_id, viewer_id, photographer_id, body, created_at) values
  ('91000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a', null, 'love this one', now() - interval '3 hours'),
  ('91000000-0000-0000-0000-000000000001', null, 'f1000000-0000-0000-0000-00000000000a', null, 'when do I get the rest?', now() - interval '2 hours'),
  ('91000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', null, 'aaaaaaaa-0000-0000-0000-000000000001', 'glad you like it', now() - interval '1 hour'),
  ('91000000-0000-0000-0000-000000000001', null, 'f1000000-0000-0000-0000-00000000000b', null, 'someone elses note', now() - interval '30 minutes'),
  ('91000000-0000-0000-0000-000000000001', null, 'f1000000-0000-0000-0000-00000000000a', null, 'hidden one', now() - interval '20 minutes'),
  ('91000000-0000-0000-0000-000000000002', null, 'f1000000-0000-0000-0000-00000000000c', null, 'private hello', now() - interval '10 minutes');
update gallery_comments set deleted_at = now() where body = 'hidden one';

\echo '── what a client sees'
select t_eq('viewer A sees own plus the photographer, not B, not hidden',
  (select json_array_length(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a'))), 3);
select t_eq('the whole-gallery note is in there (image_id null)',
  (select count(*) from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) e where e->>'image_id' is null), 1::bigint);
select t_eq('oldest first',
  (get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')->0)->>'body', 'love this one');
select t_eq('no viewer: photographer comments only',
  (select json_array_length(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', null))), 1);
select t_eq('a viewer of another gallery sees nothing here',
  (select json_array_length(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000c'))), 1);
update galleries set is_active = false where id = '91000000-0000-0000-0000-000000000003';
select t_eq('a gallery with no comments gives an empty list',
  (select json_array_length(get_gallery_comment_threads('91000000-0000-0000-0000-000000000003', null))), 0);
update galleries set is_active = false where id = '91000000-0000-0000-0000-000000000001';
select t_eq('a closed gallery gives an empty list',
  (select json_array_length(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a'))), 0);
update galleries set is_active = true where id = '91000000-0000-0000-0000-000000000001';

\echo '── the inbox'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('two galleries have comments', (select count(*) from photographer_gallery_threads()), 2::bigint);
select t_eq('newest conversation first', (select title from photographer_gallery_threads() limit 1), 'Boudoir');
select t_eq('unread counts client comments after the marker (hidden left out)',
  (select unread from photographer_gallery_threads() where title = 'Wedding'), 3);
select t_eq('the linked client shows', (select first_name from photographer_gallery_threads() where title = 'Wedding'), 'Casey');
select t_eq('last comment is from the client, not you', (select last_comment_from_photographer from photographer_gallery_threads() where title = 'Wedding'), false);
select t_eq('badge total', photographer_gallery_unread_count(), 4);
select photographer_mark_gallery_read('91000000-0000-0000-0000-000000000001');
select t_eq('reading one clears it', (select unread from photographer_gallery_threads() where title = 'Wedding'), 0);
select t_eq('badge drops', photographer_gallery_unread_count(), 1);
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
select t_eq('another studio sees nothing', (select count(*) from photographer_gallery_threads()), 0::bigint);
select photographer_mark_gallery_read('91000000-0000-0000-0000-000000000002');
reset role;
select t_eq('the marker was not moved by the other studio', (select photographer_comments_read_at < now() - interval '1 year' from galleries where id = '91000000-0000-0000-0000-000000000002'), true);

\echo '── locked galleries stay out of the inbox'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
insert into t_state select 'tok', set_pose_pin('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select set_gallery_locked('91000000-0000-0000-0000-000000000002', true);
select set_config('request.headers', '{}', false);
select t_eq('locked and not unlocked: hidden', (select count(*) from photographer_gallery_threads()), 1::bigint);
select t_eq('and not counted', photographer_gallery_unread_count(), 0);
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select t_eq('unlocked: back', (select count(*) from photographer_gallery_threads()), 2::bigint);
reset role;

\echo '── a new comment goes in without trouble (the live ping never blocks it)'
insert into gallery_comments (gallery_id, viewer_id, body) values ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a', 'one more');
select t_eq('inserted', (select count(*) from gallery_comments where body = 'one more'), 1::bigint);

\echo '── 182: the studio avatar comes with the studio replies'
\i sql/182_gallery_comment_avatars.sql
update photographers set avatar_r2_key = 'ann/watermarks/avatar-1.webp' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('studio reply carries the avatar key',
  (select e->'photographers'->>'avatar_key' from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) e where e->>'photographer_id' is not null limit 1),
  'ann/watermarks/avatar-1.webp');
select t_eq('client comments carry no studio avatar',
  (select count(*) from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) e where e->>'photographer_id' is null and e->'photographers'->>'avatar_key' is not null), 0::bigint);

\echo '── 182: comments on a deleted photo stop showing'
select image_id as img from gallery_comments where image_id is not null and gallery_id = '91000000-0000-0000-0000-000000000001' limit 1 \gset
select count(*) as before_n from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) \gset
select count(*) as cmt_n from gallery_comments where image_id = :'img' and deleted_at is null and (photographer_id is not null or viewer_id = 'f1000000-0000-0000-0000-00000000000a') \gset
update gallery_images set deleted_at = now() where id = :'img';
select t_eq('client sees fewer after the photo is deleted',
  (select count(*) from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a'))),
  (:before_n - :cmt_n)::bigint);

\echo '── 183: the studio reply is named by display name, then studio name'
\i sql/183_studio_sender_name.sql
update gallery_images set deleted_at = null where id = :'img';
update photographers set display_name = 'Ann', business_name = 'Ann Studio' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('display name first',
  (select e->'photographers'->>'display_name' from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) e where e->>'photographer_id' is not null limit 1), 'Ann');
update photographers set display_name = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('studio name when no display name',
  (select e->'photographers'->>'display_name' from json_array_elements(get_gallery_comment_threads('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-00000000000a')) e where e->>'photographer_id' is not null limit 1), 'Ann Studio');
