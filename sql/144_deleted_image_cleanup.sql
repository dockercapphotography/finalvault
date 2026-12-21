-- 144: a deleted photo leaves nothing pointing at it (v1.7.0).
--
-- Deleting a photo removes its files from storage straight away, but the
-- gallery_images row is only marked (deleted_at), so the foreign keys
-- that would tidy up after a real delete never run. Everything that
-- still pointed at the photo showed a broken image:
--   - client favorites (gallery_favorites) and your bookmarks (pinned_images)
--   - the gallery cover (cover_image_id / cover_r2_key)
--   - a folder cover picked from that photo (gallery_folders.cover_r2_key)
--   - website photos picked from galleries (microsites: hero, about,
--     hero cycle/mosaic, gallery photos, and testimonial photos)
--   - a review's photo and a review request's suggested photo
--   - a client's submitted selection (gallery_selections.image_ids)
-- Comments and the activity log are history and stay as they are.
--
-- fv_forget_image does that cleanup for one photo. A trigger runs it when
-- a photo is marked deleted; a second one clears copies of the photo's
-- file name when a row is really deleted (a whole gallery deleted). The
-- last block runs it once for every photo deleted before today.
--
-- Copies of a file name are only cleared when no live photo still uses
-- that file, so a shared file is never cut off from a photo that has it.

-- All or nothing: if any step fails, nothing is changed.
begin;

-- 0. The live columns this expects (checked Dec 20). Stop before changing
--    anything if one is different.
do $$
declare
  v_bad text;
begin
  select string_agg(want.tbl || '.' || want.col || ' (' || coalesce(c.udt_name, 'missing') || ', expected ' || want.udt || ')', ', ')
    into v_bad
  from (values
    ('microsites', 'testimonials', 'jsonb'),
    ('microsites', 'hero_image_key', 'text'),
    ('microsites', 'about_photo_key', 'text'),
    ('microsites', 'gallery_source_image_keys', '_text'),
    ('microsites', 'hero_cycle_image_keys', '_text'),
    ('microsites', 'hero_mosaic_image_keys', '_text'),
    ('gallery_selections', 'image_ids', '_uuid'),
    ('gallery_folders', 'cover_r2_key', 'text'),
    ('galleries', 'cover_r2_key', 'text'),
    ('galleries', 'cover_image_id', 'uuid'),
    ('testimonial_submissions', 'photo_r2_key', 'text'),
    ('testimonial_submissions', 'gallery_image_id', 'uuid'),
    ('testimonial_requests', 'suggested_photo_key', 'text'),
    ('pinned_images', 'image_id', 'uuid'),
    ('gallery_favorites', 'image_id', 'uuid')
  ) as want(tbl, col, udt)
  left join information_schema.columns c
    on c.table_schema = 'public' and c.table_name = want.tbl and c.column_name = want.col
  where c.udt_name is distinct from want.udt;
  if v_bad is not null then
    raise exception '144 stopped, nothing changed: unexpected column types: %', v_bad;
  end if;
end $$;

-- 1. Clear copies of a photo's file name (folder covers, website photos,
--    review photos; gallery covers are in step 2). Skipped while a live photo still uses the file.
create or replace function public.fv_forget_image_key(p_preview_key text, p_except_image uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_preview_key is null then return; end if;
  if exists (
    select 1 from gallery_images
    where preview_r2_key = p_preview_key and deleted_at is null
      and (p_except_image is null or id <> p_except_image)
  ) then
    return;
  end if;

  update gallery_folders set cover_r2_key = null, cover_focus_x = 0.5, cover_focus_y = 0.5
  where cover_r2_key = p_preview_key;

  update testimonial_submissions set photo_r2_key = null where photo_r2_key = p_preview_key;
  update testimonial_requests set suggested_photo_key = null where suggested_photo_key = p_preview_key;

  update microsites set hero_image_key = null where hero_image_key = p_preview_key;
  update microsites set about_photo_key = null where about_photo_key = p_preview_key;
  update microsites set
    gallery_source_image_keys = array_remove(gallery_source_image_keys, p_preview_key),
    hero_cycle_image_keys = array_remove(hero_cycle_image_keys, p_preview_key),
    hero_mosaic_image_keys = array_remove(hero_mosaic_image_keys, p_preview_key)
  where p_preview_key = any(gallery_source_image_keys)
     or p_preview_key = any(hero_cycle_image_keys)
     or p_preview_key = any(hero_mosaic_image_keys);

  -- Published testimonials keep their words; only the photo goes.
  update microsites m set testimonials = (
    select coalesce(jsonb_agg(
      case when t.e ->> 'photo_gallery_image_key' = p_preview_key
        then t.e - 'photo_gallery_image_key' - 'photo_focus_x' - 'photo_focus_y'
        else t.e end
      order by t.o), '[]'::jsonb)
    from jsonb_array_elements(m.testimonials) with ordinality as t(e, o)
  )
  where jsonb_typeof(m.testimonials) = 'array'
    and m.testimonials @> jsonb_build_array(jsonb_build_object('photo_gallery_image_key', p_preview_key));
end $$;

-- 2. Everything that points at one photo by its id, plus its file name.
create or replace function public.fv_forget_image(p_image_id uuid, p_preview_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from gallery_favorites where image_id = p_image_id;
  delete from pinned_images where image_id = p_image_id;

  -- The gallery cover, chosen by id or saved by file name. (Done here,
  -- not in fv_forget_image_key, which also runs while a gallery is being
  -- deleted and mustn't touch that gallery's row.)
  update galleries set cover_image_id = null, cover_r2_key = null, cover_focus_x = 0.5, cover_focus_y = 0.5
  where cover_image_id = p_image_id
     or (p_preview_key is not null and cover_r2_key = p_preview_key
         and not exists (select 1 from gallery_images
                         where preview_r2_key = p_preview_key and deleted_at is null and id <> p_image_id));

  update gallery_selections set image_ids = array_remove(image_ids, p_image_id)
  where p_image_id = any(image_ids);

  update testimonial_submissions set gallery_image_id = null where gallery_image_id = p_image_id;

  perform fv_forget_image_key(p_preview_key, p_image_id);
end $$;

-- 3. Run it when a photo is marked deleted...
create or replace function public.fv_gallery_image_marked_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    perform fv_forget_image(new.id, new.preview_r2_key);
  end if;
  return new;
end $$;

drop trigger if exists gallery_images_forget_deleted on gallery_images;
create trigger gallery_images_forget_deleted
  after update of deleted_at on gallery_images
  for each row execute function fv_gallery_image_marked_deleted();

-- ...and when a row is really deleted (its gallery was deleted). The
-- foreign keys already handle favorites, bookmarks and covers by id;
-- this clears copies of the file name elsewhere (e.g. a folder cover
-- picked from a photo in the deleted gallery).
create or replace function public.fv_gallery_image_removed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.deleted_at is null then
    perform fv_forget_image_key(old.preview_r2_key, old.id);
  end if;
  return old;
end $$;

drop trigger if exists gallery_images_forget_removed on gallery_images;
create trigger gallery_images_forget_removed
  after delete on gallery_images
  for each row execute function fv_gallery_image_removed();

-- Only the triggers call these.
revoke all on function public.fv_forget_image_key(text, uuid) from public, anon, authenticated;
revoke all on function public.fv_forget_image(uuid, text) from public, anon, authenticated;
revoke all on function public.fv_gallery_image_marked_deleted() from public, anon, authenticated;
revoke all on function public.fv_gallery_image_removed() from public, anon, authenticated;

-- 4. Tidy up after every photo deleted before today.
do $$
declare
  r record;
  n integer := 0;
begin
  for r in select id, preview_r2_key from gallery_images where deleted_at is not null loop
    perform fv_forget_image(r.id, r.preview_r2_key);
    n := n + 1;
  end loop;
  raise notice '144: tidied up after % deleted photos', n;
end $$;

commit;
