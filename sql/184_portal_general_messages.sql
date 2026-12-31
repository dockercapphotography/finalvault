-- 184_portal_general_messages.sql
-- v1.7.3: a client can message you from their portal without a session.
--
--   * Every client has one "General" conversation (source 'portal', no
--     session). It is created by their first message, like a session's.
--   * clients.chat_enabled (default on) is the per-client off switch. Off
--     hides General in their portal and refuses new messages; what is already
--     said stays. Sessions keep their own switch (sessions.chat_enabled).
--   * The four portal_* functions take a null p_session_id to mean General.
--     Same names, same arguments, so the app's older calls still work.
--   * portal_get_conversations lists General first when it has messages, and
--     last when it has none (the client can still start it).
-- Exactly the live functions (checked Dec 30) with only these changes.
-- Safe to run more than once. Run after: 183_studio_sender_name.sql
--
-- Rollback: put conversations_shape back as it was (portal needs a session),
-- drop conversations_general_key and clients.chat_enabled (after deleting any
-- General conversations), and re-run the four functions from sql/157 and 171.

begin;

alter table public.clients add column if not exists chat_enabled boolean not null default true;

-- A portal conversation may now have no session (General). Website ones are unchanged.
alter table public.conversations drop constraint if exists conversations_shape;
alter table public.conversations add constraint conversations_shape check (
  (source = 'portal' and client_id is not null and visitor_key is null)
  or (source = 'website' and visitor_key is not null and visitor_email is not null and session_id is null));

create unique index if not exists conversations_general_key
  on public.conversations (client_id) where source = 'portal' and session_id is null;

-- The client's conversations: General, then each session that has chat on.
create or replace function public.portal_get_conversations(p_token text, p_password text default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
  v_chat boolean;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;
  select coalesce(chat_enabled, true) into v_chat from clients where id = chk.client_id;

  return json_build_object('ok', true,
    'conversations', (
      select coalesce(json_agg(x.j order by x.sort_at desc), '[]'::json) from (
        select coalesce(c.last_message_at, '-infinity'::timestamptz) as sort_at,
               json_build_object(
                 'session_id', null,
                 'session_name', 'General',
                 'session_date', null,
                 'conversation_id', c.id,
                 'closed', c.closed_at is not null,
                 'last_message_at', c.last_message_at,
                 'last_message_preview', c.last_message_preview,
                 'last_message_from_photographer', (
                   select m.from_photographer from messages m
                    where m.conversation_id = c.id and m.deleted_at is null
                    order by m.created_at desc limit 1),
                 'last_message_author', (
                   select coalesce(nullif(p.display_name, ''), nullif(p.business_name, ''), 'Your photographer')
                     from photographers p where p.id = chk.photographer_id),
                 'unread', coalesce(c.last_photographer_message_at > coalesce(c.client_read_at, '-infinity'::timestamptz), false),
                 'unread_count', coalesce((
                   select count(*)::integer from messages m
                    where m.conversation_id = c.id and m.from_photographer and m.deleted_at is null
                      and m.created_at > coalesce(c.client_read_at, '-infinity'::timestamptz)), 0)
               ) as j
          from (select 1) one
          left join conversations c on c.client_id = chk.client_id and c.source = 'portal' and c.session_id is null
         where v_chat
        union all
        select coalesce(c.last_message_at, s.created_at),
               json_build_object(
                 'session_id', s.id,
                 'session_name', s.name,
                 'session_date', s.session_date,
                 'conversation_id', c.id,
                 'closed', c.closed_at is not null,
                 'last_message_at', c.last_message_at,
                 'last_message_preview', c.last_message_preview,
                 'last_message_from_photographer', (
                   select m.from_photographer from messages m
                    where m.conversation_id = c.id and m.deleted_at is null
                    order by m.created_at desc limit 1),
                 'last_message_author', (
                   select coalesce(nullif(p.display_name, ''), nullif(p.business_name, ''), 'Your photographer')
                     from photographers p where p.id = s.photographer_id),
                 'unread', coalesce(c.last_photographer_message_at > coalesce(c.client_read_at, '-infinity'::timestamptz), false),
                 'unread_count', coalesce((
                   select count(*)::integer from messages m
                    where m.conversation_id = c.id and m.from_photographer and m.deleted_at is null
                      and m.created_at > coalesce(c.client_read_at, '-infinity'::timestamptz)), 0)
               )
          from sessions s
          left join conversations c on c.session_id = s.id and c.client_id = chk.client_id and c.source = 'portal'
         where s.client_id = chk.client_id and s.chat_enabled
      ) x));
end $$;

-- One conversation's messages. A null session is General.
create or replace function public.portal_get_messages(p_token text, p_password text, p_session_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
  v_session sessions;
  v_conv conversations;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;

  if p_session_id is null then
    if not coalesce((select chat_enabled from clients where id = chk.client_id), true) then
      return json_build_object('ok', false, 'error', 'not_available');
    end if;
    select * into v_conv from conversations
     where client_id = chk.client_id and source = 'portal' and session_id is null;
  else
    select * into v_session from sessions where id = p_session_id and client_id = chk.client_id and chat_enabled;
    if v_session.id is null then
      return json_build_object('ok', false, 'error', 'not_available');
    end if;
    select * into v_conv from conversations
     where session_id = v_session.id and client_id = chk.client_id and source = 'portal';
  end if;

  return json_build_object('ok', true,
    'conversation_id', v_conv.id,
    'closed', v_conv.closed_at is not null,
    'messages', case when v_conv.id is null then '[]'::json else fv_conversation_messages(v_conv.id, true) end);
end $$;

-- Send a message; the conversation is created by the first one. A null session is General.
create or replace function public.portal_send_message(
  p_token text, p_password text, p_session_id uuid, p_body text, p_client_msg_id uuid default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
  v_session sessions;
  v_conv conversations;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;
  if v_body = '' then return json_build_object('ok', false, 'error', 'empty'); end if;
  if char_length(v_body) > 2000 then return json_build_object('ok', false, 'error', 'too_long'); end if;

  if p_session_id is null then
    if not coalesce((select chat_enabled from clients where id = chk.client_id), true) then
      return json_build_object('ok', false, 'error', 'not_available');
    end if;
    insert into conversations (photographer_id, source, session_id, client_id)
    values (chk.photographer_id, 'portal', null, chk.client_id)
    on conflict (client_id) where source = 'portal' and session_id is null do nothing;
    select * into v_conv from conversations
     where client_id = chk.client_id and source = 'portal' and session_id is null
       for update;
  else
    select * into v_session from sessions where id = p_session_id and client_id = chk.client_id and chat_enabled;
    if v_session.id is null then
      return json_build_object('ok', false, 'error', 'not_available');
    end if;
    insert into conversations (photographer_id, source, session_id, client_id)
    values (v_session.photographer_id, 'portal', v_session.id, chk.client_id)
    on conflict (session_id, client_id) where source = 'portal' do nothing;
    select * into v_conv from conversations
     where session_id = v_session.id and client_id = chk.client_id and source = 'portal'
       for update;
  end if;

  if v_conv.closed_at is not null then
    return json_build_object('ok', false, 'error', 'closed');
  end if;
  if p_client_msg_id is null or not exists (
       select 1 from messages where conversation_id = v_conv.id and client_msg_id = p_client_msg_id) then
    if (select count(*) from messages
         where conversation_id = v_conv.id and not from_photographer and created_at > now() - interval '1 minute') >= 10 then
      return json_build_object('ok', false, 'error', 'rate_limited');
    end if;
  end if;

  v_id := fv_add_message(v_conv.id, false, v_body, p_client_msg_id);
  return json_build_object('ok', true, 'conversation_id', v_conv.id, 'message_id', v_id);
end $$;

create or replace function public.portal_mark_read(p_token text, p_password text, p_session_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;
  update conversations set client_read_at = now()
   where client_id = chk.client_id and source = 'portal'
     and session_id is not distinct from p_session_id;
  return json_build_object('ok', true);
end $$;

commit;
