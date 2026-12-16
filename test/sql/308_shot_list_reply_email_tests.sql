-- Behaviour tests for 142 (reply emails to clients). Fresh copy, as postgres.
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
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement');
insert into pose_library_images (id, photographer_id, r2_key, title) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'Lean');
insert into session_shot_lists (id, session_id, share_token) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-reply');
insert into shot_list_items (id, shot_list_id, source, library_image_id) values
  ('17000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000001');
insert into shot_list_viewers (id, shot_list_id, session_id, display_name, email) values
  ('e0000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000001', 's-emma', 'Emma', 'emma@example.com'),
  ('e0000000-0000-0000-0000-000000000002', '5a000000-0000-0000-0000-000000000001', 's-jake', 'Jake', 'jake@example.com'),
  ('e0000000-0000-0000-0000-000000000003', '5a000000-0000-0000-0000-000000000001', 's-mom', 'Mom', 'mom@example.com');
insert into vault.decrypted_secrets values ('activity_push_secret', 'shh');

create temp table sent as select 0 as n;
create or replace function t_calls() returns bigint language sql as $$ select count(*) from net.calls where url like '%send-shot-list-replies' $$;
create or replace function t_last() returns jsonb language sql as $$ select body from net.calls where url like '%send-shot-list-replies' order by id desc limit 1 $$;
create or replace function t_age(p interval) returns void language sql as $$
  update shot_list_comments set created_at = created_at - p where reply_emailed_at is null $$;

\echo '── new columns'
select t_eq('every viewer has an unsubscribe token', (select count(distinct unsubscribe_token) from shot_list_viewers), 3::bigint);
select t_eq('emails on by default', (select bool_or(reply_emails_off) from shot_list_viewers), false);

\echo '── who gets an email'
-- Emma and Jake talk about the pose; Mom only on the whole list.
insert into shot_list_comments (shot_list_id, item_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000001', 'By the river?'),
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000002', 'Blue shirt?');
insert into shot_list_comments (shot_list_id, viewer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003', 'What time?');
insert into shot_list_comments (shot_list_id, item_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Yes, around 5'),
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Blue works');
select t_eq('nothing before 10 quiet minutes', flush_shot_list_replies(), 0);
select t_age('9 minutes');
select t_eq('still nothing at 9', flush_shot_list_replies(), 0);
select t_age('2 minutes');
select t_eq('one conversation closes', flush_shot_list_replies(), 1);
select t_eq('one email request for it', t_calls(), 1::bigint);
select t_eq('to the pose''s commenters only', (select jsonb_array_length(t_last() -> 'viewerIds')), 2);
select t_eq('Mom (whole list only) is not in it', (select t_last() -> 'viewerIds' ? 'e0000000-0000-0000-0000-000000000003'), false);
select t_eq('both replies, oldest first', (select jsonb_array_length(t_last() -> 'commentIds')), 2);
select t_eq('the pose', (select t_last() ->> 'itemId'), '17000000-0000-0000-0000-00000000000a');
select t_eq('replies marked done', (select count(*) from shot_list_comments where photographer_id is not null and reply_emailed_at is null), 0::bigint);
select t_eq('client comments untouched', (select count(*) from shot_list_comments where viewer_id is not null and reply_emailed_at is not null), 0::bigint);
select t_eq('flushing again sends nothing', flush_shot_list_replies(), 0);

\echo '── whole list, hidden replies, someone who has it open'
insert into shot_list_comments (shot_list_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Around 4');
select t_age('11 minutes');
select flush_shot_list_replies();
select t_eq('whole-list reply goes to Mom', (select t_last() ->> 'itemId' is null and t_last() -> 'viewerIds' = '["e0000000-0000-0000-0000-000000000003"]'::jsonb), true);
insert into shot_list_comments (shot_list_id, item_id, photographer_id, body, deleted_at) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'oops', now());
select t_age('11 minutes');
select t_eq('a hidden reply closes its group', flush_shot_list_replies(), 1);
select t_eq('but sends nothing', t_calls(), 2::bigint);
insert into shot_list_comments (shot_list_id, item_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Bring a jacket');
select t_age('11 minutes');
update shot_list_viewers set last_opened_at = now() where id = 'e0000000-0000-0000-0000-000000000001';
select flush_shot_list_replies();
select t_eq('Emma had it open since: only Jake', (select t_last() -> 'viewerIds'), '["e0000000-0000-0000-0000-000000000002"]'::jsonb);

\echo '── opening the list (visitors)'
update shot_list_viewers set last_opened_at = null;
set role anon;
select mark_shot_list_open('tok-reply', 'e0000000-0000-0000-0000-000000000002');
select mark_shot_list_open('wrong-token', 'e0000000-0000-0000-0000-000000000001');
select t_fail($$select * from shot_list_viewers$$, 'permission denied');
reset role;
select t_eq('marked with the right token', (select last_opened_at is not null from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000002'), true);
select t_eq('not with a wrong token', (select last_opened_at is null from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000001'), true);
update shot_list_viewers set last_opened_at = now() - interval '10 seconds' where id = 'e0000000-0000-0000-0000-000000000002';
select mark_shot_list_open('tok-reply', 'e0000000-0000-0000-0000-000000000002');
select t_eq('at most twice a minute', (select last_opened_at < now() - interval '5 seconds' from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000002'), true);
update session_shot_lists set is_active = false;
update shot_list_viewers set last_opened_at = null;
select mark_shot_list_open('tok-reply', 'e0000000-0000-0000-0000-000000000002');
select t_eq('not when the link is off', (select last_opened_at is null from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000002'), true);
insert into shot_list_comments (shot_list_id, item_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Link is off');
select t_age('11 minutes');
select t_eq('a list with its link off closes', flush_shot_list_replies(), 1);
select t_eq('and emails nobody', t_calls(), 3::bigint);
update session_shot_lists set is_active = true;

\echo '── unsubscribing'
set role anon;
select t_eq('a wrong token does nothing', stop_shot_list_reply_emails('not-a-real-token-at-all') ->> 'ok', 'false');
reset role;
select set_config('t.jake', (select unsubscribe_token from shot_list_viewers where id = 'e0000000-0000-0000-0000-000000000002'), false);
set role anon;
select t_eq('Jake unsubscribes', stop_shot_list_reply_emails(current_setting('t.jake')) ->> 'session_name', 'Emma & Jake');
reset role;
select t_eq('only Jake is off', (select string_agg(display_name, ',') from shot_list_viewers where reply_emails_off), 'Jake');
insert into shot_list_comments (shot_list_id, item_id, photographer_id, body) values
  ('5a000000-0000-0000-0000-000000000001', '17000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'One more thing');
select t_age('11 minutes');
select flush_shot_list_replies();
select t_eq('Jake is left out', (select t_last() -> 'viewerIds'), '["e0000000-0000-0000-0000-000000000001"]'::jsonb);

\echo '── access and the log'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$select flush_shot_list_replies()$$, 'permission denied');
reset role;
select t_eq('log rows default to list sends', (select column_default from information_schema.columns where table_name = 'shot_list_email_log' and column_name = 'kind'), '''list''::text');
select t_fail($$insert into shot_list_email_log (shot_list_id, photographer_id, sent_to, subject, kind) values ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'x@example.com', 's', 'other')$$, 'kind_check');
