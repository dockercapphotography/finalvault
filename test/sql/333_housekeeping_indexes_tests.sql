-- Behaviour tests for 174 (foreign-key indexes, function search paths, duplicate index, primary keys). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

-- The stub's galleries table has no created_at (the live one does); add it and run the migration again,
-- which also shows the migration picks the index up once the column is there.
alter table galleries add column created_at timestamptz default now();
\i sql/174_housekeeping_indexes.sql

-- Indexes on tables the test copy has.
select t_eq('galleries list index exists', to_regclass('public.galleries_photographer_created_idx') is not null, true);
select t_eq('galleries list index is photographer + newest first',
  (select pg_get_indexdef(i.indexrelid) like '%(photographer_id, created_at DESC)'
     from pg_index i where i.indexrelid = to_regclass('public.galleries_photographer_created_idx')), true);
select t_eq('gallery_images.gallery_id indexed', to_regclass('public.gallery_images_gallery_id_idx') is not null, true);
select t_eq('sessions.client_id indexed', to_regclass('public.sessions_client_id_idx') is not null, true);
select t_eq('sessions.photographer_id indexed', to_regclass('public.sessions_photographer_id_idx') is not null, true);
select t_eq('the old galleries.photographer_id name is not used', to_regclass('public.galleries_photographer_id_idx') is null, true);

-- The foreign keys the advisor named, on tables the test copy has, are all covered.
select t_eq('named foreign keys are indexed',
  (select count(*) from pg_constraint c
    where c.conname in ('gallery_images_gallery_id_fkey', 'sessions_client_id_fkey', 'sessions_photographer_id_fkey',
                        'galleries_photographer_id_fkey', 'gallery_favorites_gallery_id_fkey')
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indisvalid and i.indkey[0] = c.conkey[1])),
  0::bigint);

-- Running the migration again changes nothing and does not fail.
select count(*) as idx_before from pg_indexes where schemaname = 'public' \gset
\i sql/174_housekeeping_indexes.sql
select t_eq('second run adds no indexes', (select count(*) from pg_indexes where schemaname = 'public'), :idx_before::bigint);

-- Function search paths. fv_keep_lock_flag exists in the test copy; the email helpers only live, so make one.
select t_eq('fv_keep_lock_flag has a pinned search_path',
  (select proconfig::text like '%search_path=public, pg_temp%' from pg_proc where oid = to_regprocedure('public.fv_keep_lock_flag()')), true);
create function public.fv_escape_html(p text) returns text language sql immutable as $f$
  select replace(replace(p, '&', '&amp;'), '<', '&lt;') $f$;
\i sql/174_housekeeping_indexes.sql
select t_eq('a helper made later gets its search_path pinned on the next run',
  (select proconfig::text like '%search_path=public, pg_temp%' from pg_proc where oid = to_regprocedure('public.fv_escape_html(text)')), true);
select t_eq('the helper still works', public.fv_escape_html('a<b'), 'a&lt;b');

-- Primary key on the access-failure logs, and the guess limit still works.
select t_eq('gallery_access_failures has a primary key',
  exists (select 1 from pg_constraint where conrelid = 'public.gallery_access_failures'::regclass and contype = 'p'), true);
select t_eq('shot_list_access_failures has a primary key',
  exists (select 1 from pg_constraint where conrelid = 'public.shot_list_access_failures'::regclass and contype = 'p'), true);
insert into photographers (id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into galleries (id, photographer_id) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1');
select fv_gallery_guess_failed('00000000-0000-0000-0000-0000000000b1', 'pin');
select fv_gallery_guess_failed('00000000-0000-0000-0000-0000000000b1', 'pin');
select t_eq('wrong guesses are still logged, each with its own id',
  (select count(distinct id) from gallery_access_failures where gallery_id = '00000000-0000-0000-0000-0000000000b1'), 2::bigint);
select t_eq('guesses left reflects the log', fv_gallery_guesses_left('00000000-0000-0000-0000-0000000000b1', 'pin'), true);

-- The duplicate microsites index goes; the unique one stays.
create index microsites_photographer_id_idx on microsites (photographer_id);
create unique index microsites_photographer_id_key on microsites (photographer_id);
\i sql/174_housekeeping_indexes.sql
select t_eq('duplicate microsites index dropped', to_regclass('public.microsites_photographer_id_idx') is null, true);
select t_eq('unique microsites index kept', to_regclass('public.microsites_photographer_id_key') is not null, true);
