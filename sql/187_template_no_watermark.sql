-- 187: a gallery template can be set to "No watermark" (v1.7.3).
--
-- A template's "Default watermark" list had a "No watermark" choice, but
-- it saved the same empty value as "no choice made". A gallery reads an
-- empty watermark as "use my account's default", so galleries made from
-- that template were still watermarked. Galleries already have a real
-- "No watermark" setting (146: galleries.no_watermark); templates now get
-- the same one, and new galleries copy it. Off by default, so existing
-- templates behave as before.

-- All or nothing: if any step fails, nothing is changed.
begin;

do $$
declare
  v_type text;
begin
  select data_type into v_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'gallery_templates' and column_name = 'no_watermark';
  if v_type is not null and v_type <> 'boolean' then
    raise exception '187 stopped, nothing changed: gallery_templates.no_watermark already exists as %', v_type;
  end if;
end $$;

alter table public.gallery_templates add column if not exists no_watermark boolean not null default false;

commit;
