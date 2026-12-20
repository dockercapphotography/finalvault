-- Behaviour tests for 144 (a deleted photo leaves nothing pointing at it).
-- Runs on a fresh copy, as postgres. 144 is applied by this file, after
-- the tables it works on are set up the way the live database has them.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

-- The tables are the stub's (000), shaped like live. run.sh skips 144 for
-- this database; this file applies it, first with a wrong column type.

-- A wrong column type stops 144 before it changes anything.
alter table gallery_selections alter column image_ids type text[];
\set ON_ERROR_STOP 0
\i sql/144_deleted_image_cleanup.sql
\set ON_ERROR_STOP 1
select t_eq('144 stops on an unexpected column type', (select count(*)::int from pg_proc where proname = 'fv_forget_image'), 0);
alter table gallery_selections alter column image_ids type uuid[] using image_ids::uuid[];

-- Two galleries; photos A and B in gallery 1, C in gallery 2.
-- B was deleted before 144 (the backfill handles it).
insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into galleries (id) values ('91000000-0000-0000-0000-000000000001'), ('91000000-0000-0000-0000-000000000002');
insert into gallery_images (id, gallery_id, preview_r2_key, deleted_at) values
  ('a1000000-0000-0000-0000-00000000000a', '91000000-0000-0000-0000-000000000001', 'p/galleries/g1/preview/a.webp', null),
  ('a1000000-0000-0000-0000-00000000000b', '91000000-0000-0000-0000-000000000001', 'p/galleries/g1/preview/b.webp', now()),
  ('a1000000-0000-0000-0000-00000000000c', '91000000-0000-0000-0000-000000000002', 'p/galleries/g2/preview/c.webp', null);
update galleries set cover_image_id = 'a1000000-0000-0000-0000-00000000000a', cover_r2_key = 'p/galleries/g1/preview/a.webp', cover_focus_x = 0.2
  where id = '91000000-0000-0000-0000-000000000001';
insert into gallery_folders (id, name, cover_r2_key, cover_focus_x) values
  ('f1000000-0000-0000-0000-000000000001', 'F1', 'p/galleries/g1/preview/b.webp', 0.3),
  ('f1000000-0000-0000-0000-000000000002', 'F2', 'p/galleries/g2/preview/c.webp', 0.3),
  ('f1000000-0000-0000-0000-000000000003', 'F3', 'p/folders/f3/cover-1.jpg', 0.3);
insert into gallery_favorites (image_id) values ('a1000000-0000-0000-0000-00000000000a'), ('a1000000-0000-0000-0000-00000000000b'), ('a1000000-0000-0000-0000-00000000000c');
insert into pinned_images (image_id) values ('a1000000-0000-0000-0000-00000000000a'), ('a1000000-0000-0000-0000-00000000000c');
insert into gallery_selections (image_ids) values (array['a1000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-00000000000c']::uuid[]);
insert into testimonial_submissions (gallery_image_id, photo_r2_key) values ('a1000000-0000-0000-0000-00000000000a', 'p/galleries/g1/preview/a.webp');
insert into testimonial_requests (id, suggested_photo_key) values ('e1000000-0000-0000-0000-000000000001', 'p/galleries/g1/preview/a.webp'), ('e1000000-0000-0000-0000-000000000002', 'p/galleries/g2/preview/c.webp');
insert into microsites (photographer_id, hero_image_key, about_photo_key, gallery_source_image_keys, hero_cycle_image_keys, hero_mosaic_image_keys, testimonials) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'p/galleries/g1/preview/a.webp', 'p/galleries/g1/preview/a.webp',
   array['p/galleries/g1/preview/a.webp', 'p/galleries/g2/preview/c.webp'], array['p/galleries/g1/preview/a.webp'], array['p/galleries/g2/preview/c.webp'],
   '[{"id":"t1","quote":"Lovely","photo_gallery_image_key":"p/galleries/g1/preview/a.webp","photo_focus_x":0.4,"photo_focus_y":0.6},
     {"id":"t2","quote":"Great","photo_gallery_image_key":"p/logos/testimonial-photo-1.webp"},
     {"id":"t3","quote":"Fun"}]'::jsonb);

\i sql/144_deleted_image_cleanup.sql

-- Backfill: B (deleted before 144) no longer has favorites; the folder cover picked from it is cleared.
select t_eq('backfill: favorites of an earlier deleted photo are gone', (select count(*)::int from gallery_favorites where image_id = 'a1000000-0000-0000-0000-00000000000b'), 0);
select t_eq('backfill: a folder cover picked from it is cleared', (select cover_r2_key from gallery_folders where id = 'f1000000-0000-0000-0000-000000000001'), null::text);
select t_eq('backfill: its focus point is reset', (select cover_focus_x from gallery_folders where id = 'f1000000-0000-0000-0000-000000000001'), 0.5::double precision);
select t_eq('backfill: live photos keep their favorites', (select count(*)::int from gallery_favorites), 2);

-- Deleting photo A (the app marks deleted_at).
update gallery_images set deleted_at = now() where id = 'a1000000-0000-0000-0000-00000000000a';
select t_eq('A: favorites removed', (select count(*)::int from gallery_favorites where image_id = 'a1000000-0000-0000-0000-00000000000a'), 0);
select t_eq('A: bookmark removed', (select count(*)::int from pinned_images where image_id = 'a1000000-0000-0000-0000-00000000000a'), 0);
select t_eq('A: other photos keep favorites and bookmarks', (select count(*)::int from gallery_favorites) + (select count(*)::int from pinned_images), 2);
select t_eq('A: gallery cover cleared', (select row(cover_image_id, cover_r2_key, cover_focus_x)::text from galleries where id = '91000000-0000-0000-0000-000000000001'), row(null::uuid, null::text, 0.5::double precision)::text);
select t_eq('A: taken out of a client selection', (select image_ids from gallery_selections), array['a1000000-0000-0000-0000-00000000000c']::uuid[]);
select t_eq('A: review photo cleared', (select row(gallery_image_id, photo_r2_key)::text from testimonial_submissions), row(null::uuid, null::text)::text);
select t_eq('A: suggested photo cleared, the other kept', (select array_agg(suggested_photo_key order by id) from testimonial_requests), array[null, 'p/galleries/g2/preview/c.webp']::text[]);
select t_eq('A: website hero and about photo cleared', (select row(hero_image_key, about_photo_key)::text from microsites), row(null::text, null::text)::text);
select t_eq('A: website photo lists keep the others', (select row(gallery_source_image_keys, hero_cycle_image_keys, hero_mosaic_image_keys)::text from microsites),
  row(array['p/galleries/g2/preview/c.webp'], array[]::text[], array['p/galleries/g2/preview/c.webp'])::text);
select t_eq('A: testimonial keeps its words, loses only the photo', (select testimonials -> 0 from microsites), '{"id":"t1","quote":"Lovely"}'::jsonb);
select t_eq('A: other testimonials unchanged, in order', (select jsonb_path_query_array(testimonials, '$[*].id') from microsites), '["t1","t2","t3"]'::jsonb);
select t_eq('A: an uploaded testimonial photo is kept', (select testimonials -> 1 ->> 'photo_gallery_image_key' from microsites), 'p/logos/testimonial-photo-1.webp');
select t_eq('A: an uploaded folder cover is kept', (select cover_r2_key from gallery_folders where id = 'f1000000-0000-0000-0000-000000000003'), 'p/folders/f3/cover-1.jpg');

-- Marking an already deleted photo again changes nothing more.
update gallery_images set deleted_at = now() where id = 'a1000000-0000-0000-0000-00000000000a';
select t_eq('a second mark is harmless', (select count(*)::int from gallery_favorites), 1);

-- A file still used by a live photo is never cut off.
insert into gallery_images (id, gallery_id, preview_r2_key) values
  ('a1000000-0000-0000-0000-00000000000d', '91000000-0000-0000-0000-000000000002', 'p/galleries/g2/preview/c.webp');
update gallery_images set deleted_at = now() where id = 'a1000000-0000-0000-0000-00000000000d';
select t_eq('shared file: folder cover kept while photo C uses it', (select cover_r2_key from gallery_folders where id = 'f1000000-0000-0000-0000-000000000002'), 'p/galleries/g2/preview/c.webp');
select t_eq('shared file: website photo kept', (select hero_mosaic_image_keys from microsites), array['p/galleries/g2/preview/c.webp']);

-- Deleting a whole gallery: its photos go by cascade, and copies of their files elsewhere are cleared.
update galleries set cover_image_id = 'a1000000-0000-0000-0000-00000000000c', cover_r2_key = 'p/galleries/g2/preview/c.webp' where id = '91000000-0000-0000-0000-000000000002';
delete from galleries where id = '91000000-0000-0000-0000-000000000002';
select t_eq('gallery deleted: folder cover from its photo cleared', (select cover_r2_key from gallery_folders where id = 'f1000000-0000-0000-0000-000000000002'), null::text);
select t_eq('gallery deleted: website photos from it cleared', (select row(gallery_source_image_keys, hero_mosaic_image_keys)::text from microsites), row(array[]::text[], array[]::text[])::text);
select t_eq('gallery deleted: suggested photo cleared', (select count(*)::int from testimonial_requests where suggested_photo_key is not null), 0);

-- Only the triggers can run these.
select t_eq('signed-in users cannot call fv_forget_image', has_function_privilege('authenticated', 'public.fv_forget_image(uuid, text)', 'execute'), false);
select t_eq('signed-out visitors cannot call fv_forget_image_key', has_function_privilege('anon', 'public.fv_forget_image_key(text, uuid)', 'execute'), false);
