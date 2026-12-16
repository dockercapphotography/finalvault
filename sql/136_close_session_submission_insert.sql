-- 136_close_session_submission_insert.sql
-- Second half of 135's submission fix. RUN ONLY AFTER THE v1.7.0 APP IS LIVE
-- (its submit form uses submit_session_form; the old one inserts directly
-- and would stop working once this runs).
--
-- Removes the "public can submit to sessions" policy (with check (true),
-- for every role) and the anon INSERT grant 135 kept for the old form.
-- From here on a submission only gets in through submit_session_form,
-- which checks the form link's token.
--
-- Run after: 135_security_lockdown.sql, and after the v1.7.0 release.

begin;

drop policy if exists "public can submit to sessions" on public.session_submissions;
revoke insert on public.session_submissions from anon;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'policy_gone', not exists (select 1 from pg_policies where schemaname = 'public'
--                                and tablename = 'session_submissions' and policyname = 'public can submit to sessions'),
--   'anon_insert_gone', not has_table_privilege('anon', 'public.session_submissions', 'insert'),
--   'rpc_still_open', has_function_privilege('anon', 'public.submit_session_form(text, jsonb)', 'execute')
-- ) as result;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- create policy "public can submit to sessions" on public.session_submissions
--   for insert with check (true);
-- grant insert on public.session_submissions to anon;
