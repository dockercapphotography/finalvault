-- 147: replacing a photo keeps what pointed at it (v1.7.1).
--
-- Replacing a photo gives it new file names. The row keeps its id, so
-- favorites and bookmarks follow it, but copies of the old preview file
-- name stayed behind and pointed at a deleted file: gallery and folder
-- covers, website photos and review photos. This repoints those copies
-- whenever a photo's preview file name changes.
--
-- Run after: 146_gallery_no_watermark.sql. Safe to run before the new app
-- code is deployed.
--
-- Rollback:
--   drop trigger if exists gallery_images_repoint_replaced on gallery_images;
--   drop function if exists public.fv_gallery_image_replaced();

begin;

create or replace function public.fv_gallery_image_replaced()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old text := old.preview_r2_key;
  v_new text := new.preview_r2_key;
  v_prefix text;
begin
  if v_old is null or v_new is null or v_old = v_new then return new; end if;
  -- Only ever follow files inside this photographer's own folder.
  select 'photographers/' || photographer_id::text || '/' into v_prefix
    from galleries where id = new.gallery_id;
  if v_prefix is null or not starts_with(v_old, v_prefix) or not starts_with(v_new, v_prefix) then
    return new;
  end if;
  -- Another live photo still uses the old file: leave its copies alone.
  if exists (select 1 from gallery_images
             where preview_r2_key = v_old and deleted_at is null and id <> new.id) then
    return new;
  end if;

  update galleries set cover_r2_key = v_new where cover_r2_key = v_old;
  update gallery_folders set cover_r2_key = v_new where cover_r2_key = v_old;
  update testimonial_submissions set photo_r2_key = v_new where photo_r2_key = v_old;
  update testimonial_requests set suggested_photo_key = v_new where suggested_photo_key = v_old;
  update microsites set hero_image_key = v_new where hero_image_key = v_old;
  update microsites set about_photo_key = v_new where about_photo_key = v_old;
  update microsites set
    gallery_source_image_keys = array_replace(gallery_source_image_keys, v_old, v_new),
    hero_cycle_image_keys = array_replace(hero_cycle_image_keys, v_old, v_new),
    hero_mosaic_image_keys = array_replace(hero_mosaic_image_keys, v_old, v_new)
  where v_old = any(gallery_source_image_keys)
     or v_old = any(hero_cycle_image_keys)
     or v_old = any(hero_mosaic_image_keys);

  update microsites m set testimonials = (
    select coalesce(jsonb_agg(
      case when t.e ->> 'photo_gallery_image_key' = v_old
        then jsonb_set(t.e, '{photo_gallery_image_key}', to_jsonb(v_new))
        else t.e end
      order by t.o), '[]'::jsonb)
    from jsonb_array_elements(m.testimonials) with ordinality as t(e, o)
  )
  where jsonb_typeof(m.testimonials) = 'array'
    and m.testimonials @> jsonb_build_array(jsonb_build_object('photo_gallery_image_key', v_old));

  return new;
end $$;

drop trigger if exists gallery_images_repoint_replaced on gallery_images;
create trigger gallery_images_repoint_replaced
  after update of preview_r2_key on gallery_images
  for each row execute function fv_gallery_image_replaced();

revoke all on function public.fv_gallery_image_replaced() from public, anon, authenticated;

commit;
