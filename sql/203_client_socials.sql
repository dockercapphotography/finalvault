-- 203_client_socials.sql
--
-- Social media of clients, and a question on the questionnaire that asks for it.
--
--   clients.socials       [{ "platform": "instagram", "name": "jamiecosplays" }]
--   clients.social_asks   different names from a form, waiting for the
--                         photographer: [{ platform, name, event }]
--   questionnaire_questions.type gets 'socials'. Its answer is a list of lines
--   such as "Instagram: @jamiecosplays", so everything that shows answers as
--   text keeps working.
--
-- A form fills in platforms the client doesn't have yet. It never replaces
-- one: anyone with the link can send a form, so the photographer decides.
-- This happens when a form belongs to a client: at the booth with an order, on
-- a private session with a client, or when the photographer makes or links one.
--
-- Safe to run again. Undo:
--   drop trigger take_socials on public.session_submissions;
--   drop function public.fv_take_socials(), public.fv_read_socials(jsonb, jsonb);
--   alter table public.clients drop column socials, drop column social_asks;
--   (delete the questions of type 'socials' before narrowing the type again)

begin;

alter table public.clients add column if not exists socials jsonb not null default '[]'::jsonb;
alter table public.clients add column if not exists social_asks jsonb not null default '[]'::jsonb;
alter table public.clients drop constraint if exists clients_socials_check;
alter table public.clients add constraint clients_socials_check check (
  jsonb_typeof(socials) = 'array' and jsonb_typeof(social_asks) = 'array'
  and octet_length(socials::text) <= 8000 and octet_length(social_asks::text) <= 8000);

-- The question's type may be plain text, limited by a check, or an enum.
do $$
declare
  r record;
  v_type regtype;
begin
  if to_regclass('public.questionnaire_questions') is null then return; end if;
  select a.atttypid::regtype into v_type from pg_attribute a
   where a.attrelid = 'public.questionnaire_questions'::regclass and a.attname = 'type' and not a.attisdropped;
  if exists (select 1 from pg_type where oid = v_type and typtype = 'e') then
    execute format('alter type %s add value if not exists %L', v_type, 'socials');
  end if;
  for r in select conname, pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = 'public.questionnaire_questions'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%multi_choice%' and pg_get_constraintdef(oid) not like '%socials%' loop
    execute format('alter table public.questionnaire_questions drop constraint %I', r.conname);
    execute format('alter table public.questionnaire_questions add constraint %I %s', r.conname,
                   regexp_replace(r.def, '''multi_choice''(::[a-z ]+)?', '''multi_choice''\1, ''socials''\1'));
  end loop;
end $$;

-- The socials in a form, in the order they were given.
create or replace function public.fv_read_socials(p_questions jsonb, p_answers jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('platform', x.platform, 'name', x.name) order by x.q, x.n), '[]'::jsonb) from (
    select q.n as q, l.n, lower(btrim(split_part(l.line, ':', 1))) as platform,
           left(regexp_replace(btrim(substr(l.line, strpos(l.line, ':') + 1)), '^@+', ''), 200) as name
      from jsonb_array_elements(case when jsonb_typeof(p_questions) = 'array' then p_questions else '[]'::jsonb end) with ordinality q(v, n)
     cross join lateral jsonb_array_elements_text(case when jsonb_typeof(p_answers -> (q.v ->> 'id')) = 'array' then p_answers -> (q.v ->> 'id') else '[]'::jsonb end) with ordinality l(line, n)
     where q.v ->> 'type' = 'socials' and l.n <= 12) x
   where x.platform in ('instagram', 'tiktok', 'x', 'facebook', 'threads', 'bluesky', 'youtube', 'twitch', 'website') and x.name <> ''
$$;

create or replace function public.fv_take_socials() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_session sessions;
  v_client clients;
  v_new jsonb;
  v_socials jsonb;
  v_asks jsonb;
  r record;
begin
  if tg_op = 'UPDATE' and new.client_id is not distinct from old.client_id then return new; end if;
  v_new := fv_read_socials(new.questions, new.answers);
  if v_new = '[]'::jsonb then return new; end if;
  select * into v_session from sessions where id = new.session_id;
  select * into v_client from clients
   where id = coalesce(new.client_id, case when v_session.mode = 'private' then v_session.client_id end)
     and photographer_id = v_session.photographer_id for update;
  if not found then return new; end if;

  v_socials := v_client.socials;
  v_asks := v_client.social_asks;
  for r in select e.v ->> 'platform' as platform from jsonb_array_elements(v_new) with ordinality e(v, n) group by 1 order by min(e.n) loop
    if not exists (select 1 from jsonb_array_elements(v_client.socials) s where s ->> 'platform' = r.platform) then
      v_socials := v_socials || (select jsonb_agg(e.v order by e.n) from jsonb_array_elements(v_new) with ordinality e(v, n) where e.v ->> 'platform' = r.platform);
    elsif exists (select 1 from jsonb_array_elements(v_new) e(v) where e.v ->> 'platform' = r.platform
                    and not exists (select 1 from jsonb_array_elements(v_client.socials) s where s ->> 'platform' = r.platform and lower(s ->> 'name') = lower(e.v ->> 'name'))) then
      -- Only the latest form asks.
      v_asks := (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(v_asks) a where a ->> 'platform' <> r.platform)
        || (select jsonb_agg(e.v || jsonb_build_object('event', left(coalesce(v_session.name, ''), 120))) from jsonb_array_elements(v_new) e(v) where e.v ->> 'platform' = r.platform
              and not exists (select 1 from jsonb_array_elements(v_client.socials) s where s ->> 'platform' = r.platform and lower(s ->> 'name') = lower(e.v ->> 'name')));
    end if;
  end loop;
  if v_socials is distinct from v_client.socials or v_asks is distinct from v_client.social_asks then
    update clients set socials = v_socials, social_asks = v_asks where id = v_client.id;
  end if;
  return new;
exception when others then
  -- A form that came in matters more than the socials in it.
  raise warning 'fv_take_socials: %', sqlerrm;
  return new;
end $$;

drop trigger if exists take_socials on public.session_submissions;
create trigger take_socials after insert or update of client_id on public.session_submissions
  for each row execute function public.fv_take_socials();

revoke all on function public.fv_take_socials(), public.fv_read_socials(jsonb, jsonb) from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
