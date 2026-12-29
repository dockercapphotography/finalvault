-- Behaviour tests for 163 (shot list comments in the Messages inbox). Fresh copy, as postgres.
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
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Bob', 'Bob Studio');
insert into clients (id, photographer_id, first_name, last_name, email) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com');
insert into sessions (id, photographer_id, client_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', 'Wedding'),
  ('52000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', null, 'Open day', 'Event'),
  ('53000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', null, 'Quiet session', 'Event'),
  ('54000000-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000002', null, 'Bob shoot', 'Event');
insert into session_shot_lists (id, session_id, share_token) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-a1'),
  ('5a000000-0000-0000-0000-000000000002', '52000000-0000-0000-0000-000000000002', 'tok-a2'),
  ('5a000000-0000-0000-0000-000000000003', '53000000-0000-0000-0000-000000000003', 'tok-a3'),
  ('5b000000-0000-0000-0000-000000000004', '54000000-0000-0000-0000-000000000004', 'tok-b4');
insert into shot_list_viewers (id, shot_list_id, session_id, display_name, email) values
  ('e0000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 's-emma', 'Emma', 'emma@example.com'),
  ('e0000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000002', 's-guest', 'Guest Gail', 'gail@example.com'),
  ('e0000000-0000-0000-0000-000000000004', '5b000000-0000-0000-0000-000000000004', 's-bobs', 'Bobs Client', 'bc@example.com');

create or replace function t_as(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, false);
end $$;
grant execute on function t_as(uuid) to authenticated;

\echo '-- a stand-in for Supabase''s realtime.send'
create schema realtime;
create table realtime.ping_log (id serial primary key, topic text, event text, payload text, is_private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$
  insert into realtime.ping_log (topic, event, payload, is_private) values (topic, event, payload::text, private);
$$;
grant usage on schema realtime to public;
grant execute on function realtime.send(jsonb, text, text, boolean) to public;

\echo '-- new column: lists that existed before count as read'
select t_eq('read marker column exists', (select count(*) from information_schema.columns
  where table_name = 'session_shot_lists' and column_name = 'photographer_comments_read_at'), 1::bigint);
update session_shot_lists set photographer_comments_read_at = now() - interval '1 day';

\echo '-- comments: Emma (client), Gail (guest), the studio'
insert into shot_list_comments (shot_list_id, viewer_id, body, created_at) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Can we do the river?', now() - interval '3 hours'),
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'And one with the dog', now() - interval '2 hours'),
  ('5a000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'Hello from Gail', now() - interval '5 hours'),
  ('5b000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000004', 'Bob only', now() - interval '1 hour');
insert into shot_list_comments (shot_list_id, photographer_id, body, created_at) values
  ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Yes to both', now() - interval '1 hour');

\echo '-- the inbox rows'
set role authenticated;
select t_as('aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('only lists with comments, only mine', (select count(*) from photographer_shot_list_threads()), 2::bigint);
select t_eq('newest first', (select session_name from photographer_shot_list_threads() limit 1), 'Hale wedding');
select t_eq('named after the session''s client', (select first_name || ' ' || last_name from photographer_shot_list_threads() where session_name = 'Hale wedding'), 'Emma Hale');
select t_eq('no client: the last commenter is there to use', (select commenter_name from photographer_shot_list_threads() where session_name = 'Open day'), 'Guest Gail');
select t_eq('latest comment is the studio''s reply', (select last_comment_preview from photographer_shot_list_threads() where session_name = 'Hale wedding'), 'Yes to both');
select t_eq('flagged as from the studio', (select last_comment_from_photographer from photographer_shot_list_threads() where session_name = 'Hale wedding'), true);
select t_eq('last client comment time is the dog one', (select last_client_comment_at < now() - interval '90 minutes' from photographer_shot_list_threads() where session_name = 'Hale wedding'), true);
select t_eq('unread counts client comments only', (select unread from photographer_shot_list_threads() where session_name = 'Hale wedding'), 2);
select t_eq('unread total', photographer_shot_list_unread_count(), 3);

\echo '-- hidden comments are left out'
reset role;
update shot_list_comments set deleted_at = now() where body = 'And one with the dog';
set role authenticated;
select t_as('aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('hidden one not counted', (select unread from photographer_shot_list_threads() where session_name = 'Hale wedding'), 1);
select t_eq('total follows', photographer_shot_list_unread_count(), 2);
reset role;
update shot_list_comments set deleted_at = null where body = 'And one with the dog';

\echo '-- reading clears one list; a new client comment makes it unread again'
set role authenticated;
select t_as('aaaaaaaa-0000-0000-0000-000000000001');
select photographer_mark_shot_list_read('5a000000-0000-0000-0000-000000000001');
select t_eq('Hale wedding read', (select unread from photographer_shot_list_threads() where session_name = 'Hale wedding'), 0);
select t_eq('Open day still unread', (select unread from photographer_shot_list_threads() where session_name = 'Open day'), 1);
select t_eq('total is just Open day', photographer_shot_list_unread_count(), 1);
reset role;
insert into shot_list_comments (shot_list_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'One more thing');
set role authenticated;
select t_as('aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('unread again: 1', (select unread from photographer_shot_list_threads() where session_name = 'Hale wedding'), 1);
select t_eq('and it is on top', (select session_name from photographer_shot_list_threads() limit 1), 'Hale wedding');
reset role;

\echo '-- other studios'
set role authenticated;
select t_as('bbbbbbbb-0000-0000-0000-000000000002');
select t_eq('Bob sees only his own', (select string_agg(session_name, ',') from photographer_shot_list_threads()), 'Bob shoot');
select t_eq('Bob''s unread is his own', photographer_shot_list_unread_count(), 1);
reset role;
select photographer_comments_read_at as ann_read_before from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001' \gset
set role authenticated;
select t_as('bbbbbbbb-0000-0000-0000-000000000002');
select photographer_mark_shot_list_read('5a000000-0000-0000-0000-000000000001');
reset role;
select t_eq('Bob cannot mark Ann''s list read',
  (select photographer_comments_read_at from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001'), :'ann_read_before'::timestamptz);

\echo '-- live pings'
truncate realtime.ping_log;
insert into shot_list_comments (shot_list_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'Ping me');
select t_eq('a comment pings the studio once', (select count(*) from realtime.ping_log where topic = 'photographer:aaaaaaaa-0000-0000-0000-000000000001' and event = 'ping' and payload = '{}'), 1::bigint);
select t_eq('and nobody else', (select count(*) from realtime.ping_log), 1::bigint);
truncate realtime.ping_log;
update shot_list_comments set deleted_at = now() where body = 'Ping me';
select t_eq('hiding pings too', (select count(*) from realtime.ping_log), 1::bigint);
truncate realtime.ping_log;
update shot_list_comments set body = 'edited' where body = 'Bob only';
select t_eq('an edit that is not a hide pings nothing', (select count(*) from realtime.ping_log), 0::bigint);

\echo '-- a comment still saves when Realtime is broken'
drop function realtime.send(jsonb, text, text, boolean);
insert into shot_list_comments (shot_list_id, viewer_id, body)
  values ('5a000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'No realtime');
select t_eq('saved', (select count(*) from shot_list_comments where body = 'No realtime'), 1::bigint);

\echo '-- who can call what'
set role anon;
select t_fail($$select * from photographer_shot_list_threads()$$, 'permission denied');
select t_fail($$select photographer_shot_list_unread_count()$$, 'permission denied');
select t_fail($$select photographer_mark_shot_list_read(gen_random_uuid())$$, 'permission denied');
reset role;
