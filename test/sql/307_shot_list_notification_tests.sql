-- Behaviour tests for 141 (shot list bell entries and batched push). Fresh copy, as postgres.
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

insert into photographers (id, display_name, business_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob', 'Bob Studio');
insert into clients (id, photographer_id, first_name, last_name, email) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Stone', 'Emma@Example.com');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement');
insert into pose_library_images (id, photographer_id, r2_key, title) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'Lean'),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/2.webp', 'Dip');
insert into session_shot_lists (id, session_id, share_token) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-notify');
insert into shot_list_items (id, shot_list_id, source, library_image_id) values
  ('17000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000001'),
  ('17000000-0000-0000-0000-00000000000b', '5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000002');
insert into shot_list_viewers (id, shot_list_id, session_id, display_name, email) values
  ('e0000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 'sess-emma', 'Em', 'emma@example.com'),
  ('e0000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001', 'sess-jake', 'Jake', 'jake@example.com');
insert into vault.decrypted_secrets values ('activity_push_secret', 'shh');

create temp view emma_bell as
  select n.* from notifications n where n.type = 'shot_list_activity' and n.title like 'Emma Stone%';

\echo '── one bell entry per person, updated in place'
insert into shot_list_favorites (shot_list_id, item_id, viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000001');
select t_eq('a favorite makes a bell entry', (select count(*) from emma_bell), 1::bigint);
select t_eq('named after the matching client', (select title from emma_bell), 'Emma Stone favorited 1 pose');
select t_eq('the list and session underneath', (select body from emma_bell), 'Shot list · Emma & Jake');
select t_eq('opens the session at the shot list', (select url from emma_bell), '/sessions/51000000-0000-0000-0000-000000000001#shot-list');
update notifications set created_at = now() - interval '1 hour';
insert into shot_list_favorites (shot_list_id, item_id, viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-000000000001');
insert into shot_list_comments (shot_list_id, item_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000001', 'By the river?');
select t_eq('still one entry', (select count(*) from emma_bell), 1::bigint);
select t_eq('it adds up', (select title from emma_bell), 'Emma Stone favorited 2 poses and left a comment');
select t_eq('moved back to the top (unread again)', (select created_at > now() - interval '1 minute' from emma_bell), true);

\echo '── favorites count each pose once'
delete from shot_list_favorites where item_id = '17000000-0000-0000-0000-00000000000b';
insert into shot_list_favorites (shot_list_id, item_id, viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-000000000001');
select t_eq('unfavorite + favorite is still 2 poses', (select title from emma_bell), 'Emma Stone favorited 2 poses and left a comment');

\echo '── uploads, other people, the photographer'
insert into shot_list_items (shot_list_id, source, r2_key, file_size, status, uploaded_by_viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', 'client', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/lists/5a000000-0000-0000-0000-000000000001/u1.webp', 1, 'pending', 'e0000000-0000-0000-0000-000000000001');
select t_eq('all three kinds', (select title from emma_bell), 'Emma Stone favorited 2 poses, left a comment and added a photo');
insert into shot_list_comments (shot_list_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 'Blanket?');
insert into shot_list_comments (shot_list_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 'Or two?');
select t_eq('someone else gets their own entry, named as they typed', (select title from notifications where title like 'Jake%'), 'Jake left 2 comments');
insert into shot_list_comments (shot_list_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Yes, bring one');
select t_eq('the photographer''s own reply adds nothing', (select count(*) from notifications), 2::bigint);
select t_eq('a library pose added by the photographer adds nothing', (select count(*) from shot_list_activity where kind = 'upload'), 1::bigint);

\echo '── batches close after the quiet period'
select t_eq('nothing closes while they are active', flush_shot_list_batches(), 0);
select t_eq('no push yet', (select count(*) from net.calls), 0::bigint);
update shot_list_activity set occurred_at = now() - interval '6 minutes';
select t_eq('both people close after 5 quiet minutes', flush_shot_list_batches(), 2);
select t_eq('one push each', (select count(*) from net.calls), 2::bigint);
select t_eq('push carries the summary', (select count(*) from net.calls where body ->> 'body' = 'Emma Stone favorited 2 poses, left a comment and added a photo'), 1::bigint);
select t_eq('push mode and title', (select body ->> 'mode' || ' / ' || (body ->> 'title') from net.calls where body ->> 'body' like 'Jake%'), 'shot_list / Shot list · Emma & Jake');
select t_eq('push sends the secret', (select headers ->> 'X-Activity-Push-Secret' from net.calls limit 1), 'shh');
select t_eq('push for Ann', (select body ->> 'photographerId' from net.calls limit 1), 'aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('flushing again sends nothing', flush_shot_list_batches(), 0);
insert into shot_list_favorites (shot_list_id, item_id, viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000002');
select t_eq('new activity after a batch starts a new entry', (select count(*) from notifications where title like 'Jake%'), 2::bigint);
select t_eq('the new entry counts only the new batch', (select title from notifications where title like 'Jake%' order by created_at desc limit 1), 'Jake favorited 1 pose');

\echo '── the photographer''s settings'
insert into push_notification_preferences (photographer_id, activity_batch_minutes, shot_list) values ('aaaaaaaa-0000-0000-0000-000000000001', 30, true);
update shot_list_activity set occurred_at = now() - interval '10 minutes' where pushed_at is null;
select t_eq('a 30 minute setting waits longer', flush_shot_list_batches(), 0);
update push_notification_preferences set shot_list = false;
update shot_list_activity set occurred_at = now() - interval '40 minutes' where pushed_at is null;
select t_eq('push off still closes the batch', flush_shot_list_batches(), 1);
select t_eq('but sends nothing', (select count(*) from net.calls), 2::bigint);
select t_eq('new bell columns default on', (select column_default from information_schema.columns where table_name = 'bell_notification_preferences' and column_name = 'shot_list'), 'true');

\echo '── access'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('Ann sees her bell entries', (select count(*) from notifications where type = 'shot_list_activity'), 3::bigint);
select t_fail($$select * from shot_list_activity$$, 'permission denied');
select t_fail($$select flush_shot_list_batches()$$, 'permission denied');
select t_fail($$select fv_note_shot_list_activity('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'comment', null)$$, 'permission denied');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('Bob sees none of them', (select count(*) from notifications), 0::bigint);
reset role;
set role anon;
select t_fail($$select * from shot_list_activity$$, 'permission denied');
reset role;

\echo '── a favorite still works when the bell write fails'
alter table notifications add constraint t_block check (title <> 'Jake favorited 2 poses');
insert into shot_list_favorites (shot_list_id, item_id, viewer_id) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-000000000002');
select t_eq('the favorite was saved', (select count(*) from shot_list_favorites where viewer_id = 'e0000000-0000-0000-0000-000000000002'), 2::bigint);
alter table notifications drop constraint t_block;

\echo '── deleting the list removes its activity'
delete from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001';
select t_eq('activity gone with the list', (select count(*) from shot_list_activity), 0::bigint);
