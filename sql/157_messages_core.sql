-- 157_messages_core.sql
-- v1.7.2 Messages, slice 1 step 1: the shared conversation model.
--
-- One pair of tables for every conversation that is not a shot list or
-- gallery comment (those join the inbox later). Slice 1 uses source 'portal'
-- (a client and their session, from the client portal); source 'website'
-- is in the shape now so slice 2 needs no table change.
--
--   conversations  one per (session, client) for the portal, one per visitor
--                  for the website. Holds the inbox row: last message time and
--                  preview, who sent last, and a read marker for each side.
--   messages       1 to 2000 characters, hidden (deleted_at) never deleted.
--                  client_msg_id makes a send safe to repeat (and lets an
--                  offline outbox resend later).
--
-- Who can do what:
--   Photographers  read their own rows (RLS) and write only through the
--                  photographer_* functions below.
--   Portal clients no table access at all. They call portal_* functions with
--                  their portal token and password, the same credential as
--                  get_client_portal_data. The password check and lockout
--                  live in ONE place here (fv_portal_check) and return a
--                  status instead of raising, so a wrong guess still counts
--                  (an exception would roll the attempt counter back).
--
-- Also: sessions.chat_enabled (default on) is the per-session off switch.
-- Run after: 156_no_test_emails.sql

begin;

alter table public.sessions add column if not exists chat_enabled boolean not null default true;

-- ── Tables ──────────────────────────────────────────────────────────────

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  source text not null check (source in ('portal', 'website')),
  session_id uuid,
  client_id uuid references public.clients(id) on delete cascade,
  visitor_name text,
  visitor_email text,
  visitor_key text unique,
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  last_message_from_photographer boolean,
  last_client_message_at timestamptz,
  last_photographer_message_at timestamptz,
  photographer_read_at timestamptz,
  client_read_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint conversations_session_fk foreign key (session_id, photographer_id)
    references public.sessions (id, photographer_id) on delete cascade,
  constraint conversations_shape check (
    (source = 'portal' and client_id is not null and session_id is not null and visitor_key is null)
    or (source = 'website' and visitor_key is not null and visitor_email is not null and session_id is null)),
  constraint conversations_visitor_len check (
    char_length(coalesce(visitor_name, '')) <= 80 and char_length(coalesce(visitor_email, '')) <= 254)
);

create unique index conversations_portal_key on public.conversations (session_id, client_id) where source = 'portal';
create index conversations_inbox on public.conversations (photographer_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  from_photographer boolean not null,
  body text not null check (char_length(body) between 1 and 2000 and btrim(body) <> ''),
  client_msg_id uuid,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  reply_emailed_at timestamptz
);

create unique index messages_client_msg_key on public.messages (conversation_id, client_msg_id) where client_msg_id is not null;
create index messages_conversation on public.messages (conversation_id, created_at);

-- ── Access: photographers read their own, nothing writes directly ───────

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create policy "Photographers read own conversations" on public.conversations
  for select to authenticated using (photographer_id = auth.uid());

create policy "Photographers read own messages" on public.messages
  for select to authenticated
  using (conversation_id in (select id from public.conversations where photographer_id = auth.uid()));

revoke all on public.conversations, public.messages from public, anon, authenticated;
grant select on public.conversations, public.messages to authenticated;
grant select, insert, update, delete on public.conversations, public.messages to service_role;

-- ── Internal helpers (never callable from the app) ──────────────────────

-- The portal password check, with the same lockout as get_client_portal_data
-- (five free tries, then 15s doubling to a day; the count resets after an hour
-- without a try). Returns a status, never raises: status is one of
--   ok | invalid_link | password_required | locked | invalid_password
create or replace function public.fv_portal_check(p_token text, p_password text)
returns table (client_id uuid, photographer_id uuid, status text, retry_after_seconds numeric)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_client clients;
  v_now timestamptz := now();
  v_attempts integer;
  v_delay numeric;
begin
  select * into v_client from clients where portal_token = p_token;
  if v_client.id is null then
    return query select null::uuid, null::uuid, 'invalid_link'::text, null::numeric;
    return;
  end if;

  if v_client.portal_password_hash is not null then
    if v_client.portal_password_locked_until is not null and v_client.portal_password_locked_until > v_now then
      return query select null::uuid, null::uuid, 'locked'::text,
        extract(epoch from (v_client.portal_password_locked_until - v_now))::numeric;
      return;
    end if;
    if p_password is null then
      return query select null::uuid, null::uuid, 'password_required'::text, null::numeric;
      return;
    end if;

    if crypt(p_password, v_client.portal_password_hash) = v_client.portal_password_hash then
      update clients set portal_password_attempts = 0, portal_password_locked_until = null,
             portal_password_last_attempt_at = null
       where id = v_client.id;
    else
      if v_client.portal_password_last_attempt_at is not null
         and v_now - v_client.portal_password_last_attempt_at > interval '1 hour' then
        v_attempts := 1;
      else
        v_attempts := v_client.portal_password_attempts + 1;
      end if;
      if v_attempts > 5 then
        v_delay := least(15 * power(2, v_attempts - 6), 86400);
        update clients set portal_password_attempts = v_attempts,
               portal_password_locked_until = v_now + (v_delay || ' seconds')::interval,
               portal_password_last_attempt_at = v_now
         where id = v_client.id;
        return query select null::uuid, null::uuid, 'locked'::text, v_delay;
      else
        update clients set portal_password_attempts = v_attempts, portal_password_last_attempt_at = v_now
         where id = v_client.id;
        return query select null::uuid, null::uuid, 'invalid_password'::text, null::numeric;
      end if;
      return;
    end if;
  end if;

  return query select v_client.id, v_client.photographer_id, 'ok'::text, null::numeric;
end $$;

-- A conversation's messages as the Chat component wants them (newest 200,
-- hidden ones left out). p_as_client says whose side is reading: "mine" is
-- the reader's own messages.
create or replace function public.fv_conversation_messages(p_conversation_id uuid, p_as_client boolean)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x.j order by x.created_at), '[]'::json) from (
    select m.created_at, json_build_object(
      'id', m.id,
      'body', m.body,
      'created_at', m.created_at,
      'from_photographer', m.from_photographer,
      'mine', (m.from_photographer <> p_as_client),
      'author', case when m.from_photographer
                     then coalesce(nullif(p.business_name, ''), nullif(p.display_name, ''), 'Photographer')
                     else coalesce(cl.first_name, c.visitor_name, 'Client') end,
      'author_id', case when m.from_photographer then p.id else coalesce(cl.id, c.id) end,
      'avatar_key', case when m.from_photographer then p.avatar_r2_key else cl.avatar_r2_key end
    ) as j
    from messages m
    join conversations c on c.id = m.conversation_id
    join photographers p on p.id = c.photographer_id
    left join clients cl on cl.id = c.client_id
   where m.conversation_id = p_conversation_id and m.deleted_at is null
   order by m.created_at desc
   limit 200) x
$$;

-- Add a message and update the inbox row. Returns the message id. Repeating
-- a send with the same client_msg_id returns the first message instead.
create or replace function public.fv_add_message(
  p_conversation_id uuid, p_from_photographer boolean, p_body text, p_client_msg_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(p_body);
  v_id uuid;
begin
  if p_client_msg_id is not null then
    select id into v_id from messages where conversation_id = p_conversation_id and client_msg_id = p_client_msg_id;
    if v_id is not null then return v_id; end if;
  end if;

  insert into messages (conversation_id, from_photographer, body, client_msg_id)
  values (p_conversation_id, p_from_photographer, v_body, p_client_msg_id)
  returning id into v_id;

  update conversations set
    last_message_at = now(),
    last_message_preview = left(v_body, 140),
    last_message_from_photographer = p_from_photographer,
    last_client_message_at = case when p_from_photographer then last_client_message_at else now() end,
    last_photographer_message_at = case when p_from_photographer then now() else last_photographer_message_at end,
    photographer_read_at = case when p_from_photographer then now() else photographer_read_at end,
    client_read_at = case when p_from_photographer then client_read_at else now() end
  where id = p_conversation_id;
  return v_id;
end $$;

revoke all on function public.fv_portal_check(text, text) from public, anon, authenticated;
revoke all on function public.fv_conversation_messages(uuid, boolean) from public, anon, authenticated;
revoke all on function public.fv_add_message(uuid, boolean, text, uuid) from public, anon, authenticated;

-- ── Portal client functions (token + password is the credential) ────────
-- Every one returns json: { ok: true, ... } or { ok: false, error, ... }.
-- Errors: invalid_link, password_required, locked (+ retry_after_seconds),
-- invalid_password, not_available (no such session for this client, or chat
-- is off), closed, rate_limited, empty, too_long.

-- The client's sessions that have chat on, with where each conversation stands.
create or replace function public.portal_get_conversations(p_token text, p_password text default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;

  return json_build_object('ok', true,
    'conversations', (
      select coalesce(json_agg(json_build_object(
        'session_id', s.id,
        'session_name', s.name,
        'session_date', s.session_date,
        'conversation_id', c.id,
        'closed', c.closed_at is not null,
        'last_message_at', c.last_message_at,
        'last_message_preview', c.last_message_preview,
        'unread', coalesce(c.last_photographer_message_at > coalesce(c.client_read_at, '-infinity'::timestamptz), false)
      ) order by coalesce(c.last_message_at, s.created_at) desc), '[]'::json)
        from sessions s
        left join conversations c on c.session_id = s.id and c.client_id = chk.client_id and c.source = 'portal'
       where s.client_id = chk.client_id and s.chat_enabled));
end $$;

-- One session's conversation. No conversation yet is an empty list, not an error.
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

  select * into v_session from sessions where id = p_session_id and client_id = chk.client_id and chat_enabled;
  if v_session.id is null then
    return json_build_object('ok', false, 'error', 'not_available');
  end if;

  select * into v_conv from conversations
   where session_id = v_session.id and client_id = chk.client_id and source = 'portal';
  return json_build_object('ok', true,
    'conversation_id', v_conv.id,
    'closed', v_conv.closed_at is not null,
    'messages', case when v_conv.id is null then '[]'::json else fv_conversation_messages(v_conv.id, true) end);
end $$;

-- Send a message; the conversation is created by the first one. Repeating the
-- same p_client_msg_id is harmless. At most 10 a minute per conversation.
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
   where session_id = p_session_id and client_id = chk.client_id and source = 'portal';
  return json_build_object('ok', true);
end $$;

revoke all on function public.portal_get_conversations(text, text) from public;
revoke all on function public.portal_get_messages(text, text, uuid) from public;
revoke all on function public.portal_send_message(text, text, uuid, text, uuid) from public;
revoke all on function public.portal_mark_read(text, text, uuid) from public;
grant execute on function public.portal_get_conversations(text, text) to anon, authenticated, service_role;
grant execute on function public.portal_get_messages(text, text, uuid) to anon, authenticated, service_role;
grant execute on function public.portal_send_message(text, text, uuid, text, uuid) to anon, authenticated, service_role;
grant execute on function public.portal_mark_read(text, text, uuid) to anon, authenticated, service_role;

-- ── Photographer functions (signed in; ownership is checked inside) ─────

-- Open (or find) the conversation with a session's client, to write first.
create or replace function public.photographer_start_conversation(p_session_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_session sessions;
  v_id uuid;
begin
  select * into v_session from sessions where id = p_session_id and photographer_id = auth.uid();
  if v_session.id is null then raise exception 'Session not found'; end if;
  if v_session.client_id is null then raise exception 'This session has no client'; end if;
  if not v_session.chat_enabled then raise exception 'Chat is off for this session'; end if;

  insert into conversations (photographer_id, source, session_id, client_id)
  values (v_session.photographer_id, 'portal', v_session.id, v_session.client_id)
  on conflict (session_id, client_id) where source = 'portal' do nothing;
  select id into v_id from conversations
   where session_id = v_session.id and client_id = v_session.client_id and source = 'portal';
  return v_id;
end $$;

create or replace function public.photographer_get_messages(p_conversation_id uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from conversations where id = p_conversation_id and photographer_id = auth.uid()) then
    raise exception 'Conversation not found';
  end if;
  return fv_conversation_messages(p_conversation_id, false);
end $$;

create or replace function public.photographer_send_message(
  p_conversation_id uuid, p_body text, p_client_msg_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_conv conversations;
  v_body text := btrim(coalesce(p_body, ''));
begin
  select * into v_conv from conversations where id = p_conversation_id and photographer_id = auth.uid() for update;
  if v_conv.id is null then raise exception 'Conversation not found'; end if;
  if v_body = '' then raise exception 'Message is empty'; end if;
  if char_length(v_body) > 2000 then raise exception 'Message is too long'; end if;
  if v_conv.closed_at is not null then raise exception 'This conversation is closed'; end if;
  return fv_add_message(v_conv.id, true, v_body, p_client_msg_id);
end $$;

create or replace function public.photographer_mark_read(p_conversation_id uuid)
returns void language sql security definer set search_path = public as $$
  update conversations set photographer_read_at = now()
   where id = p_conversation_id and photographer_id = auth.uid()
$$;

create or replace function public.photographer_set_closed(p_conversation_id uuid, p_closed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update conversations set closed_at = case when p_closed then coalesce(closed_at, now()) else null end
   where id = p_conversation_id and photographer_id = auth.uid();
  if not found then raise exception 'Conversation not found'; end if;
end $$;

-- Hide one message from both sides. If it was the last one, the inbox
-- preview falls back to the newest message still shown.
create or replace function public.photographer_hide_message(p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_conv_id uuid;
  v_last messages;
begin
  update messages m set deleted_at = coalesce(m.deleted_at, now())
    from conversations c
   where m.id = p_message_id and c.id = m.conversation_id and c.photographer_id = auth.uid()
  returning m.conversation_id into v_conv_id;
  if v_conv_id is null then raise exception 'Message not found'; end if;

  select * into v_last from messages where conversation_id = v_conv_id and deleted_at is null
   order by created_at desc limit 1;
  update conversations set
    last_message_preview = left(v_last.body, 140),
    last_message_from_photographer = v_last.from_photographer
  where id = v_conv_id;
end $$;

-- For the Messages badge: conversations where the client wrote after you last read.
create or replace function public.photographer_unread_count()
returns integer language sql stable security invoker set search_path = public as $$
  select count(*)::integer from conversations
   where photographer_id = auth.uid() and last_client_message_at is not null
     and last_client_message_at > coalesce(photographer_read_at, '-infinity'::timestamptz)
$$;

revoke all on function public.photographer_start_conversation(uuid) from public, anon;
revoke all on function public.photographer_get_messages(uuid) from public, anon;
revoke all on function public.photographer_send_message(uuid, text, uuid) from public, anon;
revoke all on function public.photographer_mark_read(uuid) from public, anon;
revoke all on function public.photographer_set_closed(uuid, boolean) from public, anon;
revoke all on function public.photographer_hide_message(uuid) from public, anon;
revoke all on function public.photographer_unread_count() from public, anon;
grant execute on function public.photographer_start_conversation(uuid) to authenticated, service_role;
grant execute on function public.photographer_get_messages(uuid) to authenticated, service_role;
grant execute on function public.photographer_send_message(uuid, text, uuid) to authenticated, service_role;
grant execute on function public.photographer_mark_read(uuid) to authenticated, service_role;
grant execute on function public.photographer_set_closed(uuid, boolean) to authenticated, service_role;
grant execute on function public.photographer_hide_message(uuid) to authenticated, service_role;
grant execute on function public.photographer_unread_count() to authenticated, service_role;

commit;
