-- Behaviour tests for 179. Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_fail(p_sql text, p_expect text) returns text language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_expect || '%' then return 'ok'; end if;
    raise exception 'FAIL: % -> wrong error: %', p_sql, sqlerrm;
  end;
  raise exception 'FAIL: expected error "%" but succeeded: %', p_expect, p_sql;
end $$;
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_fail(text, text), t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;
create table t_state (k text primary key, v text);
grant all on t_state to authenticated, anon, service_role;

-- Columns live has and the stub does not (checked Dec 30).
alter table galleries add column if not exists client_name text;
alter table galleries add column if not exists event_date date;
alter table galleries add column if not exists created_at timestamptz default now();
alter table galleries add column if not exists updated_at timestamptz default now();
alter table galleries enable row level security;
create policy "own galleries" on galleries for all to public using ((select auth.uid()) = photographer_id);

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@example.com');
insert into gallery_folders (id, photographer_id, name, path) values
  ('f1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Boudoir', 'f1'),
  ('f1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Weddings', 'f2');
insert into galleries (id, photographer_id, title, folder_id) values
  ('91000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'In boudoir', 'f1000000-0000-0000-0000-000000000001'),
  ('91000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'In weddings', 'f1000000-0000-0000-0000-000000000002'),
  ('91000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Website source', null);
insert into gallery_images (gallery_id, preview_r2_key, sort_order) values
  ('91000000-0000-0000-0000-000000000001', 'k1', 1), ('91000000-0000-0000-0000-000000000003', 'k3', 1);
insert into microsites (photographer_id, enabled, gallery_source_type, gallery_source_gallery_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', true, 'gallery', '91000000-0000-0000-0000-000000000003');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
insert into t_state select 'tok', set_pose_pin('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);

\echo '── a gallery that feeds the website cannot be locked'
select t_fail($$select set_gallery_locked('91000000-0000-0000-0000-000000000003', true)$$, 'feeds your public website');
select t_eq('it is not locked', (select is_locked from galleries where id = '91000000-0000-0000-0000-000000000003'), false);
select set_gallery_locked('91000000-0000-0000-0000-000000000001', true);
select t_eq('another gallery locks fine', (select is_locked from galleries where id = '91000000-0000-0000-0000-000000000001'), true);

\echo '── deleting a folder tree with a locked gallery needs the unlock'
select set_config('request.headers', '{}', false);
select t_fail($$select delete_folder_tree('f1000000-0000-0000-0000-000000000001')$$, 'Unlock first');
reset role;
select t_eq('nothing was deleted', (select count(*) from galleries where id = '91000000-0000-0000-0000-000000000001'), 1::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('a folder with no locked gallery still deletes without the unlock', delete_folder_tree('f1000000-0000-0000-0000-000000000002') ->> 'deleted_galleries', '1');
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select t_eq('with the unlock the locked one goes too', delete_folder_tree('f1000000-0000-0000-0000-000000000001') ->> 'deleted_galleries', '1');
reset role;

\echo '── the website photo list'
select t_eq('an unlocked source gallery still lists', json_array_length(get_microsite_gallery_keys('91000000-0000-0000-0000-000000000003')), 1);
update microsites set gallery_source_gallery_id = null;
insert into galleries (id, photographer_id, title, is_locked) values ('91000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'Locked source', false);
insert into gallery_images (gallery_id, preview_r2_key) values ('91000000-0000-0000-0000-000000000004', 'k4');
update microsites set gallery_source_gallery_id = '91000000-0000-0000-0000-000000000004';
select t_eq('before locking it lists', json_array_length(get_microsite_gallery_keys('91000000-0000-0000-0000-000000000004')), 1);
select set_config('fv.lock_sync', '1', false);
update galleries set is_locked = true where id = '91000000-0000-0000-0000-000000000004';
select set_config('fv.lock_sync', '0', false);
select t_eq('once locked it lists nothing', json_array_length(get_microsite_gallery_keys('91000000-0000-0000-0000-000000000004')), 0);
