-- Behaviour tests for 147 (replacing a photo keeps what pointed at it).
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into galleries (id, photographer_id) values ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into gallery_images (id, gallery_id, preview_r2_key) values
  ('a1000000-0000-0000-0000-00000000000a', '91000000-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp'),
  ('a1000000-0000-0000-0000-00000000000b', '91000000-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp');
update galleries set cover_r2_key = 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp', cover_focus_x = 0.2;
insert into gallery_folders (id, name, cover_r2_key) values
  ('f1000000-0000-0000-0000-000000000001', 'F1', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp'),
  ('f1000000-0000-0000-0000-000000000002', 'F2', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp');
insert into testimonial_submissions (photo_r2_key) values ('photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp');
insert into testimonial_requests (suggested_photo_key) values ('photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp');
insert into microsites (photographer_id, hero_image_key, about_photo_key, gallery_source_image_keys, hero_cycle_image_keys, hero_mosaic_image_keys, testimonials) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp',
   array['photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp'], array['photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp'], array['photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp'],
   '[{"id":"t1","photo_gallery_image_key":"photographers/aaaaaaaa-0000-0000-0000-000000000001/a.webp","photo_focus_x":0.4},{"id":"t2"}]'::jsonb);

update gallery_images set preview_r2_key = 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp' where id = 'a1000000-0000-0000-0000-00000000000a';

select t_eq('gallery cover follows, focus kept', (select row(cover_r2_key, cover_focus_x)::text from galleries), row('photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp'::text, 0.2::double precision)::text);
select t_eq('folder covers: only the one using the photo moves', (select array_agg(cover_r2_key order by name) from gallery_folders), array['photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp']);
select t_eq('review photo follows', (select photo_r2_key from testimonial_submissions), 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp');
select t_eq('suggested photo follows', (select suggested_photo_key from testimonial_requests), 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp');
select t_eq('website hero and about follow', (select row(hero_image_key, about_photo_key)::text from microsites), row('photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp'::text, 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp'::text)::text);
select t_eq('website lists keep their order', (select gallery_source_image_keys from microsites), array['photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp']);
select t_eq('hero cycle follows', (select hero_cycle_image_keys from microsites), array['photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp']);
select t_eq('testimonial photo follows, rest untouched', (select testimonials from microsites),
  '[{"id":"t1","photo_gallery_image_key":"photographers/aaaaaaaa-0000-0000-0000-000000000001/a2.webp","photo_focus_x":0.4},{"id":"t2"}]'::jsonb);

-- A file outside the photographer's folder is never followed.
update gallery_images set preview_r2_key = 'photographers/someone-else/x.webp' where id = 'a1000000-0000-0000-0000-00000000000b';
select t_eq('outside folder: copies left alone', (select hero_mosaic_image_keys from microsites), array['photographers/aaaaaaaa-0000-0000-0000-000000000001/b.webp']);
