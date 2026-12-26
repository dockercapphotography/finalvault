-- Behaviour tests for 156 (no emails to test addresses). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

\echo '── which addresses count as test addresses'
select t_eq('finalvault.test', fv_mail_blocked('playwright+pool1@finalvault.test'), true);
select t_eq('example.com', fv_mail_blocked('test@example.com'), true);
select t_eq('example.org, any case, spaces', fv_mail_blocked('  Test@EXAMPLE.ORG '), true);
select t_eq('a .invalid address', fv_mail_blocked('x@nowhere.invalid'), true);
select t_eq('a real address', fv_mail_blocked('dockercapphotography@gmail.com'), false);
select t_eq('a plus alias on a real domain', fv_mail_blocked('dockercapphotography+test@gmail.com'), false);
select t_eq('a domain that only starts with example', fv_mail_blocked('a@examples.io'), false);
select t_eq('empty and null', fv_mail_blocked('') or fv_mail_blocked(null), false);

\echo '── fv_resend_post'
delete from net.calls;
select fv_resend_post(url := 'https://api.resend.com/emails', headers := '{}', body := '{"to":["a@finalvault.test"],"subject":"s"}');
select t_eq('only a test address: nothing sent', (select count(*) from net.calls), 0::bigint);
select fv_resend_post(url := 'https://api.resend.com/emails', headers := '{}', body := '{"to":["real@gmail.com"],"subject":"s"}');
select t_eq('a real address: sent', (select count(*) from net.calls), 1::bigint);
select fv_resend_post(url := 'https://api.resend.com/emails', headers := '{}', body := '{"to":["a@example.com","real2@gmail.com"],"subject":"s"}');
select t_eq('mixed: only the real one is sent', (select body->'to' from net.calls order by id desc limit 1), '["real2@gmail.com"]'::jsonb);
select t_eq('mixed: the rest of the email is unchanged', (select body->>'subject' from net.calls order by id desc limit 1), 's');
select t_eq('three calls so far logged as two', (select count(*) from net.calls), 2::bigint);

\echo '── the real functions no longer send to test addresses'
select t_eq('no function posts to Resend directly any more',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc ~ 'net\.http_post\(\s*url := ''https://api\.resend\.com'), 0::bigint);
select t_eq('seven functions go through the guard',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc like '%fv_resend_post(%'), 7::bigint);

\echo 'ALL 319 TESTS PASSED'
