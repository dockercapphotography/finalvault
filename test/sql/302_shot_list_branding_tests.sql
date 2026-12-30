-- Behaviour tests for 133 (branding on the client shot list page). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

-- A has an enabled microsite; B has none (only an account logo); C's microsite is off.
-- Since 168 the dark logo lives on the photographer and the microsite follows it.
insert into photographers (id, display_name, business_name, logo_r2_key, logo_dark_r2_key) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio', 'photographers/a/logo.png', 'photographers/a/dark.png'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob', null, 'photographers/b/logo.png', null),
  ('cccccccc-0000-0000-0000-000000000001', 'Cat', 'Cat Co', null, null);
insert into microsites (photographer_id, enabled, studio_name, logo_r2_key, logo_dark_r2_key, theme, accent_color) values
  ('aaaaaaaa-0000-0000-0000-000000000001', true, 'Ann Photography', null, 'photographers/a/dark.png', 'linen', '#aa5500'),
  ('cccccccc-0000-0000-0000-000000000001', false, 'Should not show', 'x', 'y', 'noir', '#000000');
insert into sessions (id, photographer_id, name, type, session_date) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement', '2027-01-10'),
  ('52000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bob shoot', 'Portrait', null),
  ('53000000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Cat shoot', 'Event', null);
insert into session_shot_lists (session_id, share_token, is_active) values
  ('51000000-0000-0000-0000-000000000001', 'tok-a', true),
  ('52000000-0000-0000-0000-000000000001', 'tok-b', true),
  ('53000000-0000-0000-0000-000000000001', 'tok-c', false);
update session_shot_lists set is_active = true where share_token = 'tok-c';

set role anon;
\echo '── microsite branding'
select t_eq('has_microsite', get_shot_list_by_token('tok-a') -> 'branding' ->> 'has_microsite', 'true');
select t_eq('microsite studio name wins', get_shot_list_by_token('tok-a') -> 'branding' ->> 'studio_name', 'Ann Photography');
select t_eq('account logo when the microsite has none', get_shot_list_by_token('tok-a') -> 'branding' ->> 'logo_r2_key', 'photographers/a/logo.png');
select t_eq('dark logo', get_shot_list_by_token('tok-a') -> 'branding' ->> 'logo_dark_r2_key', 'photographers/a/dark.png');
select t_eq('theme', get_shot_list_by_token('tok-a') -> 'branding' ->> 'theme', 'linen');
select t_eq('accent', get_shot_list_by_token('tok-a') -> 'branding' ->> 'accent_color', '#aa5500');
select t_eq('session type', get_shot_list_by_token('tok-a') -> 'session' ->> 'type', 'Engagement');
select t_eq('session name still there', get_shot_list_by_token('tok-a') -> 'session' ->> 'name', 'Emma & Jake');

\echo '── no microsite: studio name falls back to the display name'
select t_eq('no microsite', get_shot_list_by_token('tok-b') -> 'branding' ->> 'has_microsite', 'false');
select t_eq('display name', get_shot_list_by_token('tok-b') -> 'branding' ->> 'studio_name', 'Bob');
select t_eq('account logo', get_shot_list_by_token('tok-b') -> 'branding' ->> 'logo_r2_key', 'photographers/b/logo.png');
select t_eq('no theme', get_shot_list_by_token('tok-b') -> 'branding' ->> 'theme', null);

\echo '── a disabled microsite is ignored'
select t_eq('disabled microsite', get_shot_list_by_token('tok-c') -> 'branding' ->> 'has_microsite', 'false');
select t_eq('business name', get_shot_list_by_token('tok-c') -> 'branding' ->> 'studio_name', 'Cat Co');
reset role;

\echo '── an inactive list still returns nothing'
update session_shot_lists set is_active = false where share_token = 'tok-a';
set role anon;
select t_eq('inactive', get_shot_list_by_token('tok-a')::text, null);
select t_eq('unknown token', get_shot_list_by_token('nope')::text, null);
reset role;

\echo 'ALL 302 TESTS PASSED'
