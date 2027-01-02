-- Behaviour tests for 203 (social media of clients). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

-- The type limited by a check, and by an enum.
drop table if exists questionnaire_questions;
create table questionnaire_questions (id uuid primary key default gen_random_uuid(), template_id uuid, type text not null check (type in ('short_text', 'multi_choice', 'date')));
\i sql/203_client_socials.sql
\i sql/203_client_socials.sql
insert into questionnaire_questions (type) values ('socials'), ('date');
select t_eq('one check is left', (select count(*) from pg_constraint where conrelid = 'questionnaire_questions'::regclass and contype = 'c'), 1::bigint);
do $$ begin insert into questionnaire_questions (type) values ('other'); raise exception 'FAIL other types are still refused'; exception when check_violation then null; end $$;
drop table questionnaire_questions;
create table questionnaire_questions (id uuid primary key default gen_random_uuid(), type varchar(40) check (type in ('short_text', 'multi_choice')));
\i sql/203_client_socials.sql
insert into questionnaire_questions (type) values ('socials');
drop table questionnaire_questions;
create type q_type as enum ('short_text', 'multi_choice');
create table questionnaire_questions (id uuid primary key default gen_random_uuid(), type q_type);
\i sql/203_client_socials.sql
insert into questionnaire_questions (type) values ('socials');
select t_eq('an enum works too', (select count(*) from questionnaire_questions where type = 'socials'), 1::bigint);

\set me '00000000-0000-0000-0000-0000000000a1'
\set jamie '00000000-0000-0000-0000-0000000000b1'
insert into photographers (id) values (:'me'), ('00000000-0000-0000-0000-0000000000a2') on conflict do nothing;
insert into clients (id, photographer_id, first_name) values (:'jamie', :'me', 'Jamie'), ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'Other');
insert into sessions (id, photographer_id, client_id, name, mode) values
  ('00000000-0000-0000-0000-0000000000e1', :'me', null, 'GAMA', 'walkup'), ('00000000-0000-0000-0000-0000000000e2', :'me', :'jamie', 'Portraits', 'private');
create function t_form(p_session text, p_client uuid, variadic p_lines text[]) returns uuid language sql as $$
  insert into session_submissions (session_id, client_id, email, questions, answers)
  values (('00000000-0000-0000-0000-0000000000' || p_session)::uuid, p_client, 'j@example.com', '[{"id":"q0","type":"short_text"},{"id":"q1","type":"socials"}]', jsonb_build_object('q0', 'Instagram: @no', 'q1', to_jsonb(p_lines))) returning id $$;
create function t_names() returns text language sql as $$select string_agg(s ->> 'platform' || '=' || (s ->> 'name'), ' ' order by n) from clients, jsonb_array_elements(socials) with ordinality x(s, n) where first_name = 'Jamie'$$;
create function t_asks() returns text language sql as $$select string_agg(s ->> 'platform' || '=' || (s ->> 'name') || '/' || (s ->> 'event'), ' ') from clients, jsonb_array_elements(social_asks) s where first_name = 'Jamie'$$;

select t_form('e1', null, 'Instagram: @jamie') as walkup \gset
select t_eq('nobody yet: nothing happens', t_names(), null);
update session_submissions set client_id = :'jamie' where id = :'walkup';
select t_eq('linked: it moves to the client', t_names(), 'instagram=jamie');
select t_form('e2', null, 'Instagram: @JAMIE', 'TikTok: @jamie.makes', 'Nonsense: x', 'Website: shop.example.com/a:b', 'X: ') is not null as ok;
select t_eq('a private session knows its client; missing ones are added', t_names(), 'instagram=jamie tiktok=jamie.makes website=shop.example.com/a:b');
select t_eq('the same name asks nothing', t_asks(), null);
select t_form('e1', :'jamie', 'Instagram: @other', 'TikTok: @jamie.makes') is not null as ok;
select t_eq('a different one never replaces', t_names(), 'instagram=jamie tiktok=jamie.makes website=shop.example.com/a:b');
select t_eq('it asks', t_asks(), 'instagram=other/GAMA');
select t_form('e1', :'jamie', 'Instagram: @third') is not null as ok;
select t_eq('only the latest asks', t_asks(), 'instagram=third/GAMA');
update clients set socials = '[]', social_asks = '[]';
select t_form('e1', :'jamie', 'Instagram: @one', 'Instagram: @two') is not null as ok;
select t_eq('two of the same platform', t_names(), 'instagram=one instagram=two');
update clients set socials = '[]', social_asks = '[]';
select t_form('e1', :'jamie', 'TikTok: @a', 'Bluesky: @b', 'Instagram: @c') is not null as ok;
select t_eq('in the order they were given', t_names(), 'tiktok=a bluesky=b instagram=c');
select t_form('e1', '00000000-0000-0000-0000-0000000000b2', 'Instagram: @wrong') is not null as ok;
select t_eq('never on another studio''s client', (select socials from clients where first_name = 'Other'), '[]'::jsonb);
insert into session_submissions (session_id, client_id, email, questions, answers) values
  ('00000000-0000-0000-0000-0000000000e1', :'jamie', 'j@example.com', '"odd"', '[]'), ('00000000-0000-0000-0000-0000000000e1', :'jamie', 'j@example.com', '[{"id":"q1","type":"socials"}]', '{"q1":"text"}');
select t_eq('odd forms still come in', (select count(*) from session_submissions where questions = '"odd"'), 1::bigint);
