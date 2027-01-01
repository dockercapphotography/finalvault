-- Behaviour tests for 196 (the under-18 question). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon;

-- Columns the live tables have and the stub doesn't.
alter table questionnaire_templates add column if not exists header_text text, add column if not exists require_agreement boolean default false,
  add column if not exists agreement_label text, add column if not exists confirmation_message text,
  add column if not exists collect_email boolean default false, add column if not exists collect_name boolean default false,
  add column if not exists redirect_url text, add column if not exists redirect_label text,
  add column if not exists redirect_auto boolean not null default false, add column if not exists redirect_delay_seconds int not null default 5,
  add column if not exists cover_image_r2_key text, add column if not exists cover_focus_x numeric, add column if not exists cover_focus_y numeric;
alter table sessions add column if not exists description text;
create table if not exists questionnaire_questions (id uuid primary key default gen_random_uuid(), template_id uuid, type text, label text, options jsonb, required boolean, sort_order int);

grant execute on function get_submit_form_data(text, uuid) to anon; -- from 083

insert into photographers (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2') on conflict do nothing;
insert into sessions (id, photographer_id, name, submit_token) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Con', 'tok');
insert into questionnaire_templates (id, photographer_id, name, ask_under_18) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'Asks', true),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', 'Does not', default),
  ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000a2', 'Not yours', true);

create function t_send(p_q text, p_under text) returns text language plpgsql as $$
begin
  return submit_session_form('tok', jsonb_build_object('email', ' dana@example.com ', 'credit_handle', 'Dana', 'questions', '[]'::jsonb, 'answers', '{}'::jsonb,
    'agreed_to_terms', true, 'questionnaire_id', case when p_q is not null then '00000000-0000-0000-0000-0000000000' || p_q end, 'under_18', p_under::jsonb))::text;
exception when raise_exception then return sqlerrm;
end $$;
create function t_saved(p_id text) returns text language sql security definer as
  $$select format('%s %s %s', email, agreed_to_terms, coalesce(under_18::text, 'null')) from session_submissions where id = p_id::uuid$$;
grant execute on function t_send(text, text), t_saved(text) to anon;

set role anon;
select t_eq('the form is told to ask', get_submit_form_data('tok', '00000000-0000-0000-0000-0000000000c1') #>> '{questionnaire_templates,ask_under_18}', 'true');
select t_eq('off by default', get_submit_form_data('tok', '00000000-0000-0000-0000-0000000000c2') #>> '{questionnaire_templates,ask_under_18}', 'false');
select t_eq('yes is saved', t_saved(t_send('c1', 'true')), 'dana@example.com t true');
select t_eq('no is saved', t_saved(t_send('c1', 'false')), 'dana@example.com t false');
select t_eq('a form opened before the switch still works', t_saved(t_send('c1', null)), 'dana@example.com t null');
select t_eq('not kept when it was not asked', t_saved(t_send('c2', 'true')), 'dana@example.com t null');
select t_eq('without a questionnaire', t_saved(t_send(null, 'true')), 'dana@example.com t null');
select t_eq('someone else''s questionnaire', t_send('c9', 'true'), 'This form link is not valid.');
reset role;
