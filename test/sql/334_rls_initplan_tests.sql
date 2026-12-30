-- Behaviour tests for 175 (auth.uid() wrapped in (select ...) across the photographer policies). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated;

-- Every policy 175 rewrites (that this copy has) now wraps its auth calls.
create temp table fv_rewritten(name text);
insert into fv_rewritten values
  ($n$Admins can manage tiers$n$),
  ($n$Admins can view all photographers$n$),
  ($n$Photographers can create their own bell preferences$n$),
  ($n$Photographers can create their own notification preferences$n$),
  ($n$Photographers can create their own push preferences$n$),
  ($n$Photographers can delete favorites for their galleries$n$),
  ($n$Photographers can delete own push subscriptions$n$),
  ($n$Photographers can insert own profile$n$),
  ($n$Photographers can insert own push subscriptions$n$),
  ($n$Photographers can manage own galleries$n$),
  ($n$Photographers can manage own gallery_clients$n$),
  ($n$Photographers can manage own images$n$),
  ($n$Photographers can manage own tag assignments$n$),
  ($n$Photographers can manage own tags$n$),
  ($n$Photographers can manage own templates$n$),
  ($n$Photographers can manage their own folders$n$),
  ($n$Photographers can mark their own notifications read$n$),
  ($n$Photographers can read comments on their own galleries$n$),
  ($n$Photographers can read favorites for their galleries$n$),
  ($n$Photographers can read own domain$n$),
  ($n$Photographers can read own galleries' zip jobs$n$),
  ($n$Photographers can read own profile$n$),
  ($n$Photographers can read own storage$n$),
  ($n$Photographers can read selections for their galleries$n$),
  ($n$Photographers can read viewers for their own galleries$n$),
  ($n$Photographers can reply on their own galleries$n$),
  ($n$Photographers can update own images$n$),
  ($n$Photographers can update own notification preferences$n$),
  ($n$Photographers can update own profile$n$),
  ($n$Photographers can update their own bell preferences$n$),
  ($n$Photographers can update their own notification preferences$n$),
  ($n$Photographers can update their own push preferences$n$),
  ($n$Photographers can view own gallery activity$n$),
  ($n$Photographers can view own notification preferences$n$),
  ($n$Photographers can view own push subscriptions$n$),
  ($n$Photographers can view own storage$n$),
  ($n$Photographers can view their own bell preferences$n$),
  ($n$Photographers can view their own notification preferences$n$),
  ($n$Photographers can view their own notifications$n$),
  ($n$Photographers can view their own push preferences$n$),
  ($n$Photographers manage own clients$n$),
  ($n$Photographers manage own contract templates$n$),
  ($n$Photographers manage own contracts$n$),
  ($n$Photographers manage own email notification preferences$n$),
  ($n$Photographers manage own inquiry windows$n$),
  ($n$Photographers manage own invoice catalog$n$),
  ($n$Photographers manage own invoice email templates$n$),
  ($n$Photographers manage own invoice line items$n$),
  ($n$Photographers manage own invoice payments$n$),
  ($n$Photographers manage own invoice schedules$n$),
  ($n$Photographers manage own invoice template items$n$),
  ($n$Photographers manage own invoice template schedules$n$),
  ($n$Photographers manage own invoice templates$n$),
  ($n$Photographers manage own invoices$n$),
  ($n$Photographers manage own pinned galleries$n$),
  ($n$Photographers manage own pinned images$n$),
  ($n$Photographers manage own pose folder items$n$),
  ($n$Photographers manage own pose folders$n$),
  ($n$Photographers manage own pose library$n$),
  ($n$Photographers manage own review request templates$n$),
  ($n$Photographers manage own sets$n$),
  ($n$Photographers manage own shot list email templates$n$),
  ($n$Photographers manage own shot list items$n$),
  ($n$Photographers manage own shot list sections$n$),
  ($n$Photographers manage own shot lists$n$),
  ($n$Photographers manage own tag dismissals$n$),
  ($n$Photographers manage own tag groups$n$),
  ($n$Photographers manage own tag vocabulary$n$),
  ($n$Photographers manage own watermarks$n$),
  ($n$Photographers manage their own shoot type questionnaires$n$),
  ($n$Photographers manage their own shoot types$n$),
  ($n$Photographers manage their own signup pages$n$),
  ($n$Photographers manage their own slots$n$),
  ($n$Photographers moderate comments on own lists$n$),
  ($n$Photographers read and remove favorites on own lists$n$),
  ($n$Photographers read and remove viewers on own lists$n$),
  ($n$Photographers read comments on own lists$n$),
  ($n$Photographers read own AI usage$n$),
  ($n$Photographers read own conversations$n$),
  ($n$Photographers read own features$n$),
  ($n$Photographers read own invoice email log$n$),
  ($n$Photographers read own messages$n$),
  ($n$Photographers read own shot list email log$n$),
  ($n$Photographers reply on own lists$n$),
  ($n$Photographers update slots on their own signup pages$n$),
  ($n$Photographers view own testimonial requests$n$),
  ($n$Photographers view own testimonial submissions$n$),
  ($n$Photographers view sends for their own sessions$n$),
  ($n$microsites_owner_all$n$),
  ($n$photographers delete own session submissions$n$),
  ($n$photographers manage own questionnaire questions$n$),
  ($n$photographers manage own questionnaire templates$n$),
  ($n$photographers manage own session galleries$n$),
  ($n$photographers manage own session questionnaires$n$),
  ($n$photographers manage own sessions$n$),
  ($n$photographers read own session submissions$n$),
  ($n$photographers update own session submissions$n$);
select t_eq('no rewritten policy still calls auth.uid() unwrapped',
  (select count(*) from pg_policies p join fv_rewritten r on r.name = p.policyname
    where p.schemaname = 'public'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~ 'auth\.(uid|jwt|role)\(\)'
      and not (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* 'select\s+auth\.'), 0::bigint);
select t_eq('the sessions policy is still there and still for all commands',
  (select cmd from pg_policies where schemaname = 'public' and tablename = 'sessions' and policyname = 'photographers manage own sessions'), 'ALL');
select count(*) as policies_before from pg_policies where schemaname = 'public' \gset

-- Second run: no error, no policy added or lost.
\i sql/175_rls_initplan.sql
select t_eq('second run leaves the same policies', (select count(*) from pg_policies where schemaname = 'public'), :policies_before::bigint);

-- Two photographers; each still sees only their own rows.
insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-00000000000a'), ('bbbbbbbb-0000-0000-0000-00000000000b');
insert into clients (id, photographer_id) values
  ('aaaaaaaa-1111-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a'),
  ('bbbbbbbb-1111-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b');
insert into sessions (id, photographer_id, name) values
  ('aaaaaaaa-2222-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'A shoot'),
  ('bbbbbbbb-2222-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b', 'B shoot');
insert into session_submissions (id, session_id, email) values
  ('aaaaaaaa-3333-0000-0000-00000000000a', 'aaaaaaaa-2222-0000-0000-00000000000a', 'a@example.com'),
  ('bbbbbbbb-3333-0000-0000-00000000000b', 'bbbbbbbb-2222-0000-0000-00000000000b', 'b@example.com');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000a';
select t_eq('A sees only A''s sessions', (select count(*) from sessions), 1::bigint);
select t_eq('A sees A''s own session', (select name from sessions), 'A shoot');
select t_eq('A sees only A''s clients', (select count(*) from clients), 1::bigint);
select t_eq('A sees only A''s profile', (select count(*) from photographers), 1::bigint);
select t_eq('A sees only submissions on A''s sessions (policy with a sub-select)', (select count(*) from session_submissions), 1::bigint);
do $$ begin
  begin
    insert into sessions (photographer_id, name) values ('bbbbbbbb-0000-0000-0000-00000000000b', 'sneaky');
    raise exception 'FAIL A could create a session for B';
  exception when insufficient_privilege then null;
  end;
end $$;
select 'ok  A cannot create a session for B' as t_eq;

set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-00000000000b';
select t_eq('B sees only B''s sessions', (select name from sessions), 'B shoot');
select t_eq('B sees only B''s submissions', (select email from session_submissions), 'b@example.com');

set request.jwt.claim.sub = '';
select t_eq('someone signed out sees no sessions', (select count(*) from sessions), 0::bigint);
select t_eq('someone signed out sees no clients', (select count(*) from clients), 0::bigint);
reset role;
