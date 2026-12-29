-- Behaviour tests for 168 (dark logo on the Profile). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
create or replace function t_fails(p_label text, p_sql text, p_expect text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like '%' || p_expect || '%' then return 'ok  ' || p_label; end if;
    raise exception 'FAIL %: wrong error: %', p_label, sqlerrm;
  end;
  raise exception 'FAIL %: it did not refuse', p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement), t_fails(text, text, text) to anon, authenticated, service_role;

-- 1. The copy step: websites that already hold a dark logo give it to the Profile.
--    (Triggers are removed so the "before" state can be built, then 168 is run again.)
drop trigger photographers_sync_dark_logo on photographers;
drop trigger microsites_take_profile_dark_logo on microsites;
update photographers set logo_dark_r2_key = null;
insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'Ann'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'Ben'),
  ('cccccccc-0000-0000-0000-00000000000c', 'Cy');
insert into microsites (photographer_id, logo_dark_r2_key) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'photographers/a/logos/microsite-logo-dark-1.webp'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', null);
\i sql/168_profile_dark_logo.sql
select t_eq('copy: Ann gets the website dark logo',
  (select logo_dark_r2_key from photographers where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
  'photographers/a/logos/microsite-logo-dark-1.webp');
select t_eq('copy: Ben (website has none) stays empty',
  (select logo_dark_r2_key from photographers where id = 'bbbbbbbb-0000-0000-0000-00000000000b'), null::text);

-- 2. Run twice is harmless.
\i sql/168_profile_dark_logo.sql
select t_eq('rerun: Ann unchanged',
  (select logo_dark_r2_key from photographers where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
  'photographers/a/logos/microsite-logo-dark-1.webp');

-- 3. The website copy follows the Profile.
update photographers set logo_dark_r2_key = 'photographers/b/logos/logo-dark-2.png' where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
select t_eq('mirror: Ben website follows a new Profile dark logo',
  (select logo_dark_r2_key from microsites where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'),
  'photographers/b/logos/logo-dark-2.png');
update photographers set logo_dark_r2_key = null where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
select t_eq('mirror: removing it on the Profile clears the website copy',
  (select logo_dark_r2_key from microsites where photographer_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), null::text);

-- 4. A website created later, and an old browser tab saving the old field.
update photographers set logo_dark_r2_key = 'photographers/c/logos/logo-dark-3.png' where id = 'cccccccc-0000-0000-0000-00000000000c';
insert into microsites (photographer_id) values ('cccccccc-0000-0000-0000-00000000000c');
select t_eq('new website: takes the Profile dark logo',
  (select logo_dark_r2_key from microsites where photographer_id = 'cccccccc-0000-0000-0000-00000000000c'),
  'photographers/c/logos/logo-dark-3.png');
update microsites set logo_dark_r2_key = 'photographers/c/logos/stale.webp' where photographer_id = 'cccccccc-0000-0000-0000-00000000000c';
select t_eq('old tab: a stale value is put back to the Profile value',
  (select logo_dark_r2_key from microsites where photographer_id = 'cccccccc-0000-0000-0000-00000000000c'),
  'photographers/c/logos/logo-dark-3.png');

-- 5. The portal reads the column signed out, and still nothing private.
select t_eq('anon: may read the dark logo column', has_column_privilege('anon', 'public.photographers', 'logo_dark_r2_key', 'select'), true);
select t_eq('anon: may still read the main logo column', has_column_privilege('anon', 'public.photographers', 'logo_r2_key', 'select'), true);
select t_eq('anon: still cannot read other columns', has_column_privilege('anon', 'public.photographers', 'payment_links', 'select'), false);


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

-- 6. Storage check: a Profile dark logo counts as used even with no website.
insert into photographers (id, display_name, logo_dark_r2_key) values
  ('dddddddd-0000-0000-0000-00000000000d', 'Di', 'photographers/d/logos/logo-dark-4.png');
select t_eq('storage check: Profile-only dark logo is used',
  (select used from fv_storage_check(array['photographers/d/logos/logo-dark-4.png'])), true);
select t_eq('storage check: an unknown file is still unused',
  (select used from fv_storage_check(array['photographers/d/logos/nothing.png'])), false);
select 'all 168 checks passed';
