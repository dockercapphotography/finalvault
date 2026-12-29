-- Behaviour tests for 164 (storage check). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

-- The test copy of the schema is a stub: add any file-name column it lacks (the live database has them all).
create table if not exists contracts (id uuid primary key default gen_random_uuid(), pdf_r2_key text);
alter table clients add column if not exists avatar_r2_key text;
alter table photographers add column if not exists avatar_r2_key text, add column if not exists invoice_logo_r2_key text, add column if not exists logo_r2_key text;
alter table galleries add column if not exists cover_r2_key text;
alter table gallery_folders add column if not exists cover_r2_key text;
alter table microsites add column if not exists about_photo_key text, add column if not exists favicon_r2_key text,
  add column if not exists gallery_image_focus jsonb, add column if not exists gallery_source_image_keys text[],
  add column if not exists hero_cycle_image_focus jsonb, add column if not exists hero_cycle_image_keys text[],
  add column if not exists hero_image_key text, add column if not exists hero_mosaic_image_focus jsonb,
  add column if not exists hero_mosaic_image_keys text[], add column if not exists logo_dark_r2_key text,
  add column if not exists testimonials jsonb;
alter table questionnaire_templates add column if not exists cover_image_r2_key text;
alter table signup_pages add column if not exists cover_image_r2_key text;
alter table testimonial_requests add column if not exists suggested_photo_key text;
alter table testimonial_submissions add column if not exists photo_r2_key text;
alter table watermarks add column if not exists r2_key text;

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into galleries (id, photographer_id, title) values
  ('9a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Live gallery');
-- gallery 9a..02 does not exist (deleted)
insert into gallery_images (id, gallery_id, original_r2_key, preview_r2_key, web_r2_key, deleted_at) values
  ('11000000-0000-0000-0000-000000000001', '9a000000-0000-0000-0000-000000000001',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/original/live.jpg',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/preview/live.webp',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/web/live.jpg', null),
  ('11000000-0000-0000-0000-000000000002', '9a000000-0000-0000-0000-000000000001',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/original/gone.jpg',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/preview/gone.webp',
   'photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/web/gone.jpg', now());
insert into microsites (photographer_id, hero_cycle_image_keys, testimonials, hero_image_key) values
  ('aaaaaaaa-0000-0000-0000-000000000001',
   array['photographers/p1/microsite/hero-a.webp', 'photographers/p1/microsite/hero-b.webp'],
   '[{"name": "Kim", "photo": "https://w.example/microsite-hero/photographers%2Fp1%2Fmicrosite%2Fkim.webp?v=2"}]',
   'photographers/p1/microsite/hero.webp');

create temp table keys (k text);
insert into keys values
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/original/live.jpg'),   -- in use
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/preview/live.webp'),
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/original/gone.jpg'),   -- deleted photo
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/web/gone.jpg'),
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000001/preview/stray.webp'),  -- other
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000002/original/a.jpg'),      -- gallery deleted
  ('photographers/p1/galleries/9a000000-0000-0000-0000-000000000002/preview/a.webp'),
  ('photographers/p1/microsite/hero-a.webp'),                                              -- used by a list column
  ('photographers/p1/microsite/kim.webp'),                                                 -- used inside JSON, %2F-encoded
  ('photographers/p1/microsite/hero.webp'),
  ('photographers/p1/microsite/unused.webp');

create temp table ans as select * from fv_storage_check((select array_agg(k) from keys));
select t_eq('one answer per name', (select count(*) from ans), 11::bigint);
select t_eq('a photo in use is used', (select used from ans where key like '%/original/live.jpg'), true);
select t_eq('an in-use original is counted as current', (select current_original from ans where key like '%/original/live.jpg'), true);
select t_eq('a preview in use is used but not an original', (select current_original from ans where key like '%/preview/live.webp'), false);
select t_eq('a deleted photo original is not used', (select used from ans where key like '%/original/gone.jpg'), false);
select t_eq('...and is flagged deleted photo', (select deleted_photo from ans where key like '%/original/gone.jpg'), true);
select t_eq('...its web copy too', (select deleted_photo from ans where key like '%/web/gone.jpg'), true);
select t_eq('a deleted photo is not a current original', (select current_original from ans where key like '%/original/gone.jpg'), false);
select t_eq('a stray file is unused, not deleted photo, gallery still there',
  (select not used and not deleted_photo and not gallery_deleted from ans where key like '%/preview/stray.webp'), true);
select t_eq('files of a deleted gallery are flagged', (select count(*) from ans where gallery_deleted and not used), 2::bigint);
select t_eq('a gallery that exists is not flagged', (select count(*) from ans where gallery_deleted and key like '%9a000000-0000-0000-0000-000000000001%'), 0::bigint);
select t_eq('a name in a list column is used', (select used from ans where key like '%hero-a.webp'), true);
select t_eq('a name inside JSON, with %2F, is used', (select used from ans where key like '%kim.webp'), true);
select t_eq('a name in a plain column is used', (select used from ans where key like '%/hero.webp'), true);
select t_eq('an unreferenced microsite file is not used', (select used from ans where key like '%unused.webp'), false);
select t_eq('folder-cover style names are answered too', (select count(*) from fv_storage_check(array['photographers/p1/folders/f1/cover-1.webp'])), 1::bigint);

-- A used folder cover
insert into gallery_folders (id, photographer_id, name, cover_r2_key) values
  ('f1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Weddings', 'photographers/p1/folders/f1/cover-1.webp');
select t_eq('a folder cover in use is used', (select used from fv_storage_check(array['photographers/p1/folders/f1/cover-1.webp'])), true);
-- A Pose Library folder cover (found missing in the live database audit)
insert into pose_folders (id, photographer_id, name, cover_r2_key) values
  ('f2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Poses',
   'photographers/p1/folders/pose-f2/cover-1.webp');
select t_eq('a Pose Library folder cover in use is used', (select used from fv_storage_check(array['photographers/p1/folders/pose-f2/cover-1.webp'])), true);
select t_eq('a pose folder cover nothing points at is not used', (select used from fv_storage_check(array['photographers/p1/folders/pose-f2/cover-2.webp'])), false);
select t_eq('the original count only counts photos that are still there', fv_storage_original_count(), 1::bigint);

-- Only the worker's key can run it
set role authenticated;
do $$ begin
  begin perform fv_storage_check(array['x']); raise exception 'FAIL: signed-in user could run it';
  exception when insufficient_privilege then null; end;
  begin perform fv_storage_original_count(); raise exception 'FAIL: signed-in user could count';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform fv_storage_check(array['x']); raise exception 'FAIL: anon could run it';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
select t_eq('the service key can run it', (select count(*) from fv_storage_check(array['x'])), 1::bigint);
reset role;
\echo ok  only the service key can run it
