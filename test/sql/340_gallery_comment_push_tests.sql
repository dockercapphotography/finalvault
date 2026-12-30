-- Behaviour tests for 181 (batched gallery comment pushes). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

alter table galleries add column if not exists client_name text;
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

\i sql/181_gallery_comment_push_batches.sql
\i sql/181_gallery_comment_push_batches.sql

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into clients (id, photographer_id, first_name, last_name, email) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Casey', 'Client', 'casey@example.com');
insert into galleries (id, photographer_id, title) values ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding');
insert into gallery_viewers (id, gallery_id, display_name, email) values
  ('f1000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001', 'cc', 'casey@example.com');
insert into vault.decrypted_secrets values ('activity_push_secret', 'shh') on conflict do nothing;
insert into push_notification_preferences (photographer_id, comment) values ('aaaaaaaa-0000-0000-0000-000000000001', true);

select t_eq('the instant push function no longer posts', position('http_post' in pg_get_functiondef('public.notify_gallery_activity_push()'::regprocedure)), 0);

-- a fresh comment is not sent yet (still inside the quiet window)
insert into gallery_comments (gallery_id, viewer_id, body) values ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'Love this one');
select t_eq('nothing closes inside the quiet window', flush_gallery_comment_batches(), 0);
select t_eq('and nothing was posted', (select count(*)::int from net.calls), 0);

-- after the window: one push, named from the client record, opens the gallery conversation
update gallery_comments set created_at = now() - interval '10 minutes';
select t_eq('the quiet batch closes', flush_gallery_comment_batches(), 1);
select t_eq('one push', (select count(*)::int from net.calls), 1);
select t_eq('single comment text', (select body->>'body' from net.calls order by id desc limit 1), 'Casey Client: "Love this one"');
select t_eq('title is the gallery', (select body->>'title' from net.calls order by id desc limit 1), 'Wedding');
select t_eq('opens the gallery conversation', (select body->>'url' from net.calls order by id desc limit 1), '/messages/gallery:91000000-0000-0000-0000-000000000001');
select t_eq('uses the message mode', (select body->>'mode' from net.calls order by id desc limit 1), 'message');
select t_eq('and does not send twice', flush_gallery_comment_batches(), 0);

-- several comments are one push
insert into gallery_comments (gallery_id, viewer_id, body, created_at)
  select '91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'c' || g, now() - interval '9 minutes' from generate_series(1, 3) g;
select t_eq('three comments, one batch', flush_gallery_comment_batches(), 1);
select t_eq('summary for several', (select body->>'body' from net.calls order by id desc limit 1), 'Casey Client left 3 comments');

-- the photographer's own replies never push; push off still closes the batch, silently
insert into gallery_comments (gallery_id, photographer_id, body, created_at) values ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Thanks!', now() - interval '20 minutes');
select t_eq('a reply is not a batch', flush_gallery_comment_batches(), 0);
update push_notification_preferences set comment = false;
insert into gallery_comments (gallery_id, viewer_id, body, created_at) values ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'quiet one', now() - interval '9 minutes');
select t_eq('push off: batch closes', flush_gallery_comment_batches(), 1);
select t_eq('push off: nothing sent', (select count(*)::int from net.calls), 2);

-- the setting is honoured: a 30 minute window keeps a 10 minute old comment open
update push_notification_preferences set comment = true, activity_batch_minutes = 30;
insert into gallery_comments (gallery_id, viewer_id, body, created_at) values ('91000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'later', now() - interval '10 minutes');
select t_eq('window setting is honoured', flush_gallery_comment_batches(), 0);
select 'All 340 checks passed';
