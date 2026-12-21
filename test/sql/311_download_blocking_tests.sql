-- Behaviour tests for 145 (blocking downloads for a set or a photo).
-- Fresh copy with every migration applied, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to anon;

-- A gallery with two sets: Previews (downloads off) and Finals (on).
-- Finals has two photos, one switched off on its own.
insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into galleries (id, photographer_id, title, share_token) values
  ('92000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding', 'tok-wedding');
insert into gallery_sets (id, gallery_id, name, sort_order, allow_downloads) values
  ('b1000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'Previews', 0, false),
  ('b1000000-0000-0000-0000-000000000002', '92000000-0000-0000-0000-000000000001', 'Finals', 1, true);
insert into gallery_images (id, gallery_id, set_id, original_r2_key, preview_r2_key, sort_order, allow_downloads) values
  ('a2000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'k/original/prev.jpg', 'k/preview/prev.webp', 0, true),
  ('a2000000-0000-0000-0000-000000000002', '92000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'k/original/final1.jpg', 'k/preview/final1.webp', 1, true),
  ('a2000000-0000-0000-0000-000000000003', '92000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'k/original/final2.jpg', 'k/preview/final2.webp', 2, false),
  ('a2000000-0000-0000-0000-000000000004', '92000000-0000-0000-0000-000000000001', null, 'k/original/loose.jpg', 'k/preview/loose.webp', 3, true);

select t_eq('new sets allow downloads by default',
  (select column_default from information_schema.columns where table_name = 'gallery_sets' and column_name = 'allow_downloads'), 'true');
select t_eq('new photos allow downloads by default',
  (select column_default from information_schema.columns where table_name = 'gallery_images' and column_name = 'allow_downloads'), 'true');

-- What the client gallery gets, as a signed-out visitor.
set role anon;
select t_eq('client: a photo in a blocked set cannot be downloaded',
  (select (e ->> 'allow_downloads')::boolean from json_array_elements(get_client_gallery_content('tok-wedding') -> 'images') e where e ->> 'id' = 'a2000000-0000-0000-0000-000000000001'), false);
select t_eq('client: a photo in an open set can',
  (select (e ->> 'allow_downloads')::boolean from json_array_elements(get_client_gallery_content('tok-wedding') -> 'images') e where e ->> 'id' = 'a2000000-0000-0000-0000-000000000002'), true);
select t_eq('client: a photo switched off on its own cannot',
  (select (e ->> 'allow_downloads')::boolean from json_array_elements(get_client_gallery_content('tok-wedding') -> 'images') e where e ->> 'id' = 'a2000000-0000-0000-0000-000000000003'), false);
select t_eq('client: a photo with no set follows its own switch',
  (select (e ->> 'allow_downloads')::boolean from json_array_elements(get_client_gallery_content('tok-wedding') -> 'images') e where e ->> 'id' = 'a2000000-0000-0000-0000-000000000004'), true);
select t_eq('client: sets say whether they allow downloads',
  (select json_agg(e ->> 'allow_downloads' order by e ->> 'name')::text from json_array_elements(get_client_gallery_content('tok-wedding') -> 'sets') e), '["true", "false"]');
select t_eq('client: still all four photos to view',
  json_array_length(get_client_gallery_content('tok-wedding') -> 'images'), 4);
select t_eq('signed-out visitors cannot ask which files are blocked',
  has_function_privilege('anon', 'public.fv_download_blocked_keys(uuid, text[])', 'execute'), false);
reset role;
select t_eq('signed-in users cannot either',
  has_function_privilege('authenticated', 'public.fv_download_blocked_keys(uuid, text[])', 'execute'), false);
select t_eq('the image server can',
  has_function_privilege('service_role', 'public.fv_download_blocked_keys(uuid, text[])', 'execute'), true);

-- What the image server is told.
select t_eq('server: the blocked files among those asked for',
  (select array_agg(k order by k) from unnest(fv_download_blocked_keys('92000000-0000-0000-0000-000000000001',
    array['k/original/prev.jpg', 'k/original/final1.jpg', 'k/original/final2.jpg', 'k/original/loose.jpg'])) k),
  array['k/original/final2.jpg', 'k/original/prev.jpg']);
select t_eq('server: nothing blocked among open files',
  fv_download_blocked_keys('92000000-0000-0000-0000-000000000001', array['k/original/final1.jpg']), '{}'::text[]);
select t_eq('server: another gallery''s id finds nothing',
  fv_download_blocked_keys('92000000-0000-0000-0000-000000000099', array['k/original/prev.jpg']), '{}'::text[]);

-- Turning the set back on frees its photos.
update gallery_sets set allow_downloads = true where id = 'b1000000-0000-0000-0000-000000000001';
select t_eq('set switched on: its photo is free again',
  fv_download_blocked_keys('92000000-0000-0000-0000-000000000001', array['k/original/prev.jpg']), '{}'::text[]);

select t_eq('templates can list sets that start with downloads off',
  (select data_type from information_schema.columns where table_name = 'gallery_templates' and column_name = 'no_download_sets'), 'ARRAY');
