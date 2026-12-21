-- 146: a gallery can be set to "No watermark" (v1.7.0).
--
-- galleries.watermark_id picks the gallery's watermark, and null there
-- means "your account's default". There was no way to say "none at all",
-- so a gallery with an account default always watermarked its uploads.
-- no_watermark = true means new uploads go up without one (watermark_id is
-- left null). Off by default, so nothing changes for existing galleries.

-- All or nothing: if any step fails, nothing is changed.
begin;

do $$
declare
  v_type text;
begin
  select data_type into v_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'galleries' and column_name = 'no_watermark';
  if v_type is not null and v_type <> 'boolean' then
    raise exception '146 stopped, nothing changed: galleries.no_watermark already exists as %', v_type;
  end if;
end $$;

alter table public.galleries add column if not exists no_watermark boolean not null default false;

commit;
