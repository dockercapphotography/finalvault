-- Behaviour tests for 190 (tool_projects, 'tools' in the phone's bottom bar). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
-- Runs a statement and says how it ended: 'ok', or the error's name.
create or replace function t_try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql; return 'ok';
exception when check_violation then return 'check';
  when unique_violation then return 'taken';
  when insufficient_privilege then return 'denied';
end $$;

grant execute on function t_eq(text, anyelement, anyelement), t_try(text) to authenticated, anon;

insert into photographers (id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2') on conflict do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
insert into tool_projects (id, tool, name, content) values
  ('00000000-0000-0000-0000-0000000000c1', 'collage', 'Mine', '{"state":{},"photos":[]}');
select t_eq('owner is filled in', (select photographer_id from tool_projects), '00000000-0000-0000-0000-0000000000a1'::uuid);
select t_eq('new project starts at revision 1', (select revision from tool_projects), 1);
with u as (update tool_projects set name = 'Renamed', revision = 2 where revision = 1 returning 1)
  select t_eq('a save from the opened revision works', (select count(*) from u), 1::bigint);
with u as (update tool_projects set name = 'Stale', revision = 2 where revision = 1 returning 1)
  select t_eq('a save from an older revision changes nothing', (select count(*) from u), 0::bigint);
select t_eq('the newer work is kept', (select name from tool_projects), 'Renamed');

select t_eq('cannot write a row for someone else',
  t_try($q$insert into tool_projects (photographer_id, tool, name) values ('00000000-0000-0000-0000-0000000000a2', 'collage', 'x')$q$), 'denied');
select t_eq('cannot hand a row to someone else',
  t_try($q$update tool_projects set photographer_id = '00000000-0000-0000-0000-0000000000a2'$q$), 'denied');
select t_eq('locked project cannot keep a thumb',
  t_try($q$insert into tool_projects (tool, name, uses_locked, thumb) values ('collage', 'x', true, 'data:image/jpeg;base64,AA')$q$), 'check');
select t_eq('thumb must be a JPEG data address',
  t_try($q$insert into tool_projects (tool, name, thumb) values ('collage', 'x', 'https://example.com/a.jpg')$q$), 'check');
select t_eq('content must be an object', t_try($q$insert into tool_projects (tool, name, content) values ('collage', 'x', '[]')$q$), 'check');
select t_eq('content has a size limit',
  t_try($q$insert into tool_projects (tool, name, content) values ('collage', 'x', jsonb_build_object('a', repeat('x', 500001)))$q$), 'check');
select t_eq('empty name refused', t_try($q$insert into tool_projects (tool, name) values ('collage', '')$q$), 'check');
select t_eq('unknown kind refused', t_try($q$insert into tool_projects (tool, kind, name) values ('collage', 'x', 'x')$q$), 'check');
select t_eq('a layout is allowed', t_try($q$insert into tool_projects (tool, kind, name) values ('collage', 'layout', 'x')$q$), 'ok');
select t_eq('a second layout with that name is refused', t_try($q$insert into tool_projects (tool, kind, name) values ('collage', 'layout', 'x')$q$), 'taken');
select t_eq('two projects may share a name', t_try($q$insert into tool_projects (tool, name) values ('collage', 'x'), ('collage', 'x')$q$), 'ok');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
select t_eq('another photographer sees nothing', (select count(*) from tool_projects), 0::bigint);
with u as (delete from tool_projects returning 1) select t_eq('and deletes nothing', (select count(*) from u), 0::bigint);
reset role;
set role anon;
select t_eq('signed out: no access', t_try('select count(*) from tool_projects'), 'denied');
reset role;

select t_eq('updated_at moves on save', (select updated_at > created_at from tool_projects where name = 'Renamed'), true);
select t_eq('tools allowed in the bottom bar',
  t_try($q$update photographers set mobile_nav_items = array['galleries','tools'] where id = '00000000-0000-0000-0000-0000000000a1'$q$), 'ok');
select t_eq('every earlier page is still allowed',
  (select bool_and(t_try(format('update photographers set mobile_nav_items = array[%L] where id = %L', k, '00000000-0000-0000-0000-0000000000a1')) = 'ok')
     from unnest(array['galleries','clients','sessions','messages','poses','financials','bookmarked','account']) k), true);
select t_eq('unknown page still refused',
  t_try($q$update photographers set mobile_nav_items = array['collage'] where id = '00000000-0000-0000-0000-0000000000a1'$q$), 'check');

delete from photographers where id = '00000000-0000-0000-0000-0000000000a1';
select t_eq('deleting the account removes its projects', (select count(*) from tool_projects), 0::bigint);
