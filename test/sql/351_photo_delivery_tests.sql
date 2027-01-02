-- Behaviour tests for 198 (edited photos to the people in them). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

-- Columns and tables the live database has and the stub doesn't.
alter table galleries add column if not exists event_date date, add column if not exists event_name text, add column if not exists theme_color text default 'light', add column if not exists grid_size text default 'regular',
  add column if not exists grid_spacing text default 'regular', add column if not exists show_guide boolean default true, add column if not exists allow_favorites boolean default true, add column if not exists allow_comments boolean default true,
  add column if not exists download_watermarked boolean default false;
create table if not exists gallery_viewers (id uuid primary key default gen_random_uuid(), gallery_id uuid references galleries(id) on delete cascade, session_id text, display_name text, email text, last_seen_at timestamptz default now());
create table if not exists gallery_comments (id uuid primary key default gen_random_uuid(), gallery_id uuid, image_id uuid, viewer_id uuid, photographer_id uuid, body text, created_at timestamptz default clock_timestamp(), deleted_at timestamptz);
-- 101, shortened
create or replace function viewer_open_gallery_id(p_viewer_id uuid) returns uuid language sql as $$ select gallery_id from gallery_viewers where id = p_viewer_id $$;
create or replace function get_or_create_gallery_viewer_by_token(p_token text, p_email text default null, p_display_name text default null) returns gallery_viewers language plpgsql security definer set search_path = public as $$
declare v gallery_viewers; g uuid;
begin
  select id into g from galleries where share_token = p_token;
  select * into v from gallery_viewers where gallery_id = g and lower(email) = lower(p_email) limit 1;
  if v.id is null then insert into gallery_viewers (gallery_id, email, display_name) values (g, p_email, p_display_name) returning * into v; end if;
  return v;
end $$;
create table if not exists session_galleries (id uuid primary key default gen_random_uuid(), session_id uuid not null references sessions(id) on delete cascade,
  gallery_id uuid not null references galleries(id) on delete cascade, sort_order int default 0, created_at timestamptz default now(), unique (session_id, gallery_id));

insert into photographers (id, display_name, business_name) values ('00000000-0000-0000-0000-0000000000a1', 'Me', 'Studio'), ('00000000-0000-0000-0000-0000000000a2', 'Other', null) on conflict (id) do update set display_name = excluded.display_name, business_name = excluded.business_name;
insert into sessions (id, photographer_id, name) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Con'), ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'Theirs');
insert into galleries (id, photographer_id, title, share_token) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Saturday', 'share1'), ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a1', 'Plain', 'share2');
-- Ann and Kid on Saturday, Sun on Sunday, Ben without a form.
insert into session_submissions (id, session_id, email, credit_handle, questions, answers, submitted_at, under_18) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Ann@Example.com', 'Ann Lee', '[]', '{}', '2027-01-09 15:00+00', false),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', 'dad@example.com', 'Dad', '[]', '{}', '2027-01-09 16:00+00', true),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b1', 'sun@example.com', 'Sun', '[]', '{}', '2027-01-10 16:00+00', false),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000b1', 'form@example.com', 'Form Only', '[]', '{}', '2027-01-09 17:00+00', null);
create function t_pick(p_n int, p_sub text, p_at timestamptz, p_photos jsonb) returns void language sql as $$
  insert into booth_picks (id, photographer_id, session_id, code, token, photos, submission_id, done_at, created_at)
  values (('20000000-0000-0000-0000-00000000000' || p_n)::uuid, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'C' || p_n, 'tok' || p_n, p_photos,
    ('00000000-0000-0000-0000-0000000000' || p_sub)::uuid, case when p_sub is not null then now() end, p_at) $$;
select t_pick(1, 'c1', '2027-01-09 15:00+00', '[{"id":"1","n":1,"name":"a.CR3","taken":"2027:01:09 10:00:01.10","camera":"R6 1"},{"id":"2","n":2,"name":"b.CR3","taken":"2027:01:09 10:00:09.50","camera":"R6 1"}]');
select t_pick(2, 'c2', '2027-01-09 16:00+00', '[{"id":"3","n":1,"name":"c.CR3","taken":"2027:01:09 11:00:00.20","camera":"R6 1"},{"id":"4","n":2,"name":"d.CR3","taken":"2027:01:09 10:00:09.90","camera":"R6 1"}]');
select t_pick(3, 'c3', '2027-01-10 16:00+00', '[{"id":"5","n":1,"name":"e.CR3","taken":"2027:01:10 11:00:00.20","camera":"R6 1"}]');
select t_pick(4, null, '2027-01-09 18:00+00', '[{"id":"6","n":1,"name":"f.CR3","taken":"2027:01:09 13:00:00.20","camera":"R6 1"}]');

create function t_img(p_n int, p_taken text, p_camera text default 'R6 1', p_gallery text default 'e1') returns void language sql as $$
  insert into gallery_images (id, gallery_id, file_name, original_r2_key, preview_r2_key, web_r2_key, sort_order, taken, camera)
  values (('30000000-0000-0000-0000-00000000000' || p_n)::uuid, ('00000000-0000-0000-0000-0000000000' || p_gallery)::uuid, 'x' || p_n || '.jpg', 'o' || p_n, 'p' || p_n, 'w' || p_n, p_n, p_taken, p_camera) $$;
create function t_id(p_n int) returns uuid language sql as $$ select ('30000000-0000-0000-0000-00000000000' || p_n)::uuid $$;
select t_img(1, '2027:01:09 10:00:01.10'); -- Ann
select t_img(2, '2027:01:09 10:00:09.90'); -- Ann and the kid in the same second, the kid's exactly
select t_img(3, '2027:01:09 10:00:09');    -- could be either
select t_img(4, '2027:01:09 11:00:00.20', 'R8 2'); -- another camera
select t_img(5, '');                       -- no details
select t_img(6, '2027:01:09 13:00:00.20'); -- picked, no form
select t_img(9, null, null, 'e2');

create function t_as(p_who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000' || p_who, false), set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_who)::text, false);
end $$;
create function t_fails(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'worked'; exception when others then return sqlerrm; end $$;
create function t_who(p_n int) returns text language sql security definer as $$
  select coalesce(string_agg(p.name, ',' order by p.name), '') from photo_person_images x join photo_people p on p.id = x.person_id where x.image_id = t_id(p_n) $$;
create function t_hidden() returns text language sql security definer as $$
  select coalesce(string_agg(sort_order::text, '' order by sort_order), '') from gallery_images where hidden_from_others $$;
create function t_person(p_name text) returns photo_people language sql security definer as $$ select * from photo_people where name = p_name $$;
create function t_seen(p_name text, p_key text) returns text language sql security definer as $$
  select coalesce(string_agg(x ->> 'preview_r2_key', ',' order by x ->> 'preview_r2_key'), '') from json_array_elements(get_person_photos((t_person(p_name)).token, true) -> p_key) x $$;
grant execute on all functions in schema public to authenticated, service_role;
grant execute on function t_fails(text) to anon;
revoke execute on function person_photo_access(text, text, boolean, text), hidden_photo_keys(uuid, text[]), claim_photo_emails(uuid, uuid, integer, uuid[], boolean), fv_refresh_hidden(uuid[]) from authenticated;

-- ── Only your own ──
set role authenticated;
select t_as('a2');
select t_eq('not someone else''s gallery', t_fails($q$select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b2')$q$), 'not_found');
select t_as('a1');
select t_eq('not someone else''s session', t_fails($q$select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b2')$q$), 'not_found');
select t_eq('a day has two ends', t_fails($q$select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', now(), null)$q$), 'bad_day');
select t_eq('no sync before a start', t_fails($q$select sync_photo_delivery('00000000-0000-0000-0000-0000000000e1')$q$), 'not_found');

-- ── Matching ──
select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', '2027-01-09 05:00+00', '2027-01-10 05:00+00');
select t_eq('people of that day', (select string_agg(name, ',' order by name) from photo_people), 'Ann Lee,Dad,Form Only');
select t_eq('email tidied', (t_person('Ann Lee')).email, 'ann@example.com');
select t_eq('by the second', t_who(1), 'Ann Lee');
select t_eq('exact beats the same second', t_who(2), 'Dad');
select t_eq('two possible people: nobody', t_who(3), '');
select t_eq('another camera', t_who(4), '');
select t_eq('no details', t_who(5), '');
select t_eq('no form', t_who(6), '');
select t_eq('hidden: under 18 and no person', t_hidden(), '23456');
select t_eq('gallery linked to the session', (select count(*)::int from session_galleries), 1);

-- ── By hand ──
select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(3)], array[(t_person('Ann Lee')).id, (t_person('Form Only')).id]);
select t_eq('two people', t_who(3), 'Ann Lee,Form Only');
select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(5)], '{}', true);
select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(1)], '{}');
select sync_photo_delivery('00000000-0000-0000-0000-0000000000e1');
select t_eq('taken off by hand stays off', t_who(1), '');
select t_eq('shown to everyone', t_hidden(), '1246');
select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(1)], array[(t_person('Ann Lee')).id, (t_person('Dad')).id], true);
select t_eq('someone under 18 in it: hidden, whatever else', t_hidden(), '1246');
select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(1)], array[(t_person('Ann Lee')).id]);
select t_eq('a photo of another gallery', t_fails($q$select set_photo_people('00000000-0000-0000-0000-0000000000e1', array[t_id(9)], '{}')$q$), 'not_found');
reset role;
-- Added later: hidden at once; a photo from Sunday brings its person along.
select t_img(7, '2027:01:10 11:00:00.20');
select t_eq('a new photo starts hidden', t_hidden(), '2467');
set role authenticated;
select sync_photo_delivery('00000000-0000-0000-0000-0000000000e1');
select t_eq('someone from another day', t_who(7), 'Sun');
select t_eq('and visible', t_hidden(), '246');

-- ── What a link shows ──
select t_eq('Ann''s own', t_seen('Ann Lee', 'mine'), 'p1,p3');
select t_eq('Ann sees the others, never hidden ones', t_seen('Ann Lee', 'others'), 'p5,p7');
select t_eq('Dad''s own', t_seen('Dad', 'mine'), 'p2');
select t_eq('no keys of other people''s originals', (select count(*)::int from json_array_elements(get_person_photos((t_person('Ann Lee')).token, true) -> 'others') x where x::text ~ '"o|share'), 0);
select t_eq('looking doesn''t count', (t_person('Ann Lee')).opened_at is null, true);
set role anon;
select t_eq('wrong link', get_person_photos('nope') is null, true);
select t_eq('customers can''t read the tables', t_fails('select count(*) from photo_people'), 'permission denied for table photo_people');
select t_eq('or change anything', t_fails($q$select sync_photo_delivery('00000000-0000-0000-0000-0000000000e1')$q$), 'permission denied for function sync_photo_delivery');
reset role;
select get_person_photos(token) is not null from photo_people where name = 'Ann Lee';
select t_eq('opened', (t_person('Ann Lee')).opened_at is not null, true);

select t_eq('a second visit is the same viewer', (select get_person_photos(token) -> 'viewer' ->> 'id' from photo_people where name = 'Ann Lee'), (select id::text from gallery_viewers where email = 'ann@example.com'));
select t_eq('looking makes no viewer', (select get_person_photos(token, true) ->> 'viewer' from photo_people where name = 'Dad') is null and not exists (select 1 from gallery_viewers where email = 'dad@example.com'), true);

-- ── Cover (199) ──
create function t_cover(p_name text) returns text language sql as $$ select get_person_photos((t_person(p_name)).token, true) -> 'gallery' ->> 'cover_r2_key' $$;
select t_eq('no cover', t_cover('Ann Lee'), null);
update galleries set cover_image_id = t_id(2) where id = '00000000-0000-0000-0000-0000000000e1';
select t_eq('a kid''s photo as the cover: not for others', t_cover('Ann Lee'), null);
select t_eq('for the kid', t_cover('Dad'), 'p2');
update galleries set cover_r2_key = 'uploaded' where id = '00000000-0000-0000-0000-0000000000e1';
select t_eq('an uploaded cover', t_cover('Ann Lee'), 'uploaded');
select t_eq('and its file', person_photo_access((t_person('Ann Lee')).token, 'uploaded') is not null, true);
select t_eq('not as a download', person_photo_access((t_person('Ann Lee')).token, 'uploaded', true) is null, true);

-- ── Comments (199) ──
insert into gallery_viewers (id, gallery_id, email, display_name) values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', 'dad@example.com', 'Dad');
insert into gallery_comments (gallery_id, image_id, viewer_id, photographer_id, body) values
  ('00000000-0000-0000-0000-0000000000e1', t_id(1), (select id from gallery_viewers where email = 'ann@example.com'), null, 'mine'),
  ('00000000-0000-0000-0000-0000000000e1', t_id(1), null, '00000000-0000-0000-0000-0000000000a1', 'answer'),
  ('00000000-0000-0000-0000-0000000000e1', t_id(2), '40000000-0000-0000-0000-000000000001', null, 'kid'),
  ('00000000-0000-0000-0000-0000000000e1', t_id(2), null, '00000000-0000-0000-0000-0000000000a1', 'to the kid'),
  ('00000000-0000-0000-0000-0000000000e1', null, null, '00000000-0000-0000-0000-0000000000a1', 'to everybody');
create function t_said(p_json json) returns text language sql as $$ select coalesce(string_agg(x ->> 'body', ',' order by n), '') from json_array_elements(p_json) with ordinality e(x, n) $$;
select t_eq('Ann''s conversations', t_said(get_person_comments((t_person('Ann Lee')).token)), 'mine,answer');
select t_eq('Dad''s', t_said(get_person_comments((t_person('Dad')).token)), 'kid,to the kid');
select t_eq('a wrong link', t_said(get_person_comments('nope')), '');
select t_eq('the gallery''s own link: nothing about the kid', t_said(get_gallery_comment_threads('00000000-0000-0000-0000-0000000000e1', null)), 'answer,to everybody');

-- ── Files ──
create function t_may(p_name text, p_key text, p_dl boolean default false, p_size text default 'web') returns boolean language sql as $$ select person_photo_access((t_person(p_name)).token, p_key, p_dl, p_size) is not null $$;
select t_eq('see own', t_may('Ann Lee', 'p1'), true);
select t_eq('see others', t_may('Ann Lee', 'p5'), true);
select t_eq('not the kid''s', t_may('Ann Lee', 'p2'), false);
select t_eq('the kid''s own', t_may('Dad', 'p2'), true);
select t_eq('download own', t_may('Ann Lee', 'o1', true, 'hires'), true);
select t_eq('not others''', t_may('Ann Lee', 'o5', true), false);
select t_eq('not an original as a preview', t_may('Ann Lee', 'o5'), false);
update photo_deliveries set full_size = false;
select t_eq('full size off', t_may('Ann Lee', 'o1', true, 'hires'), false);
select t_eq('web size still on', t_may('Ann Lee', 'o1', true), true);
update photo_deliveries set full_size = true, show_others = false;
select t_eq('others switched off', t_seen('Ann Lee', 'others') || t_may('Ann Lee', 'p5') || t_may('Ann Lee', 'p1'), 'falsetrue');
update photo_deliveries set show_others = true;
update gallery_images set allow_downloads = false where id = t_id(1);
select t_eq('downloads off for that photo', t_may('Ann Lee', 'o1', true), false);
update gallery_images set allow_downloads = true where id = t_id(1);
select t_eq('hidden files', hidden_photo_keys('00000000-0000-0000-0000-0000000000e1', array['p1', 'p2', 'o2', 'w4', 'p5'])::text, '{"any" : true, "keys" : ["p2", "o2", "w4"]}');
select t_eq('a normal gallery hides nothing', hidden_photo_keys('00000000-0000-0000-0000-0000000000e2', array['p9'])::text, '{"any" : false, "keys" : []}');
select t_eq('the gallery''s own link', (select string_agg(x ->> 'preview_r2_key', ',') from json_array_elements(get_client_gallery_content('share1') -> 'images') x), 'p1,p3,p5,p7');
select t_eq('a normal gallery is complete', (select string_agg(x ->> 'preview_r2_key', ',') from json_array_elements(get_client_gallery_content('share2') -> 'images') x), 'p9');
select t_eq('no downloads through it', fv_download_blocked_keys('00000000-0000-0000-0000-0000000000e1', array['o1', 'o2']), array['o2']);

-- ── Emails ──
create function t_claim(p_people uuid[] default null, p_again boolean default false, p_limit int default 20) returns text language sql as $$
  select coalesce(string_agg(name || cardinality(previews), ',' order by name), '') from claim_photo_emails('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', p_limit, p_people, p_again) $$;
update photo_people set sent_at = now() where name = 'Sun';
select t_eq('everyone with photos, once', t_claim(), 'Ann Lee2,Dad1,Form Only1');
select t_eq('not while it is being sent', t_claim(), '');
update photo_people set sending_at = null, sent_at = case when name <> 'Dad' then now() end;
select t_eq('only who is left', t_claim(), 'Dad1');
update photo_people set sending_at = now() - interval '5 minutes' where name = 'Dad';
select t_eq('again after it broke off', t_claim(), 'Dad1');
select t_eq('one person again', t_claim(array[(t_person('Ann Lee')).id], true), 'Ann Lee2');
select t_eq('not someone else''s', (select count(*)::int from claim_photo_emails('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e1', 20)), 0);
set role authenticated;
select t_eq('not from the browser', t_fails($q$select claim_photo_emails('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', 20)$q$), 'permission denied for function claim_photo_emails');
select t_eq('no other session after sending', t_fails($q$select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1')$q$), 'sent');
select t_eq('no way back after sending', t_fails($q$select stop_photo_delivery('00000000-0000-0000-0000-0000000000e1')$q$), 'sent');
update photo_deliveries set subject = 'Hi', message = 'There';
select t_eq('message saved', (select subject || message from photo_deliveries), 'HiThere');
select t_eq('nothing else', t_fails('update photo_deliveries set session_id = null'), 'permission denied for table photo_deliveries');
reset role;

-- ── Later ──
delete from session_submissions where credit_handle = 'Ann Lee';
select t_eq('a deleted form doesn''t break a sent link', t_seen('Ann Lee', 'mine'), 'p1,p3');
update galleries set expires_at = now() - interval '1 day' where id = '00000000-0000-0000-0000-0000000000e1';
select t_eq('expired', get_person_photos((t_person('Ann Lee')).token) ->> 'closed', 'true');
select t_eq('no files either', t_may('Ann Lee', 'p1'), false);
update galleries set expires_at = null;
update photo_people set sent_at = null, sending_at = null;
set role authenticated;
select stop_photo_delivery('00000000-0000-0000-0000-0000000000e1');
select t_eq('a normal gallery again', t_hidden(), '');
select start_photo_delivery('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1');
select t_eq('every day', (select string_agg(name, ',' order by name) from photo_people), 'Dad,Form Only,Sun');
select t_as('a2');
select t_eq('nobody else reads them', (select count(*)::int from photo_people) + (select count(*)::int from photo_deliveries) + (select count(*)::int from photo_person_images), 0);
reset role;
