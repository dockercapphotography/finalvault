-- 162: notifications for Messages (v1.7.2).
--
-- When a client messages the studio:
--   * Bell: ONE entry per conversation, updated in place ("Emma Hale sent 3
--     messages"). Each new message moves it to the top and makes it unread
--     again. It is marked read when the studio reads the conversation or
--     replies in it. The bell already hears updates through Realtime.
--   * Push: ONE push per burst, once the client has been quiet for a minute
--     (chat is more conversational than shot-list activity, so this is
--     shorter than activity_batch_minutes). Skipped when the studio has
--     already read the conversation. flush_message_batches() runs every minute
--     and delivers through send-activity-push (mode 'message').
-- When the studio replies:
--   * Email: one email to the client once the studio has stopped replying for
--     10 minutes, unless the client has read the conversation since, turned
--     these emails off, or the reply was hidden. flush_message_replies() runs
--     every minute and calls the send-message-replies Edge Function.
--
--   1. messages bell and push preference columns (on by default)
--   2. conversations.client_emails_off + unsubscribe_token
--   3. messages.pushed_at (push bookkeeping); existing messages count as done
--   4. fv_note_message + trigger on messages (the bell entry)
--   5. photographer_mark_read also marks the bell entry read
--   6. flush_message_batches() and its pg_cron job
--   7. stop_message_reply_emails(token) for the link in the email
--   8. flush_message_replies() and its pg_cron job
--
-- Notification errors never stop a message from being sent.
-- Requires: send-activity-push redeployed with the 'message' mode, and the
-- send-message-replies Edge Function (deployed with --no-verify-jwt).
-- Safe to run more than once. Run after: 161_messages_realtime_pings.sql

begin;

-- 1. preferences
alter table public.bell_notification_preferences add column if not exists messages boolean not null default true;
alter table public.push_notification_preferences add column if not exists messages boolean not null default true;

-- 2. email opt-out, one switch per conversation
alter table public.conversations add column if not exists client_emails_off boolean not null default false;
alter table public.conversations add column if not exists unsubscribe_token text not null
  default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists conversations_unsubscribe_token_key on public.conversations (unsubscribe_token);

-- 3. push bookkeeping. Messages sent before this migration are never pushed
-- or emailed (done once, when the column is first added).
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'messages' and column_name = 'pushed_at') then
    alter table public.messages add column pushed_at timestamptz;
    update public.messages set pushed_at = now() where not from_photographer;
    update public.messages set reply_emailed_at = now() where from_photographer and reply_emailed_at is null;
  end if;
end $$;

create index if not exists messages_push_pending_idx
  on public.messages (conversation_id) where not from_photographer and pushed_at is null;
create index if not exists messages_reply_pending_idx
  on public.messages (conversation_id) where from_photographer and reply_emailed_at is null;

-- 4. the bell entry
create or replace function public.fv_note_message(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_name text;
  v_n integer;
  v_notif uuid;
  v_title text;
  v_body text;
  v_url text := '/messages/' || p_conversation_id::text;
begin
  select cv.photographer_id, cv.photographer_read_at, cv.visitor_name,
         cl.first_name, cl.last_name, s.name as session_name
    into c
    from conversations cv
    left join clients cl on cl.id = cv.client_id
    left join sessions s on s.id = cv.session_id
   where cv.id = p_conversation_id;
  if not found then return; end if;

  -- One writer at a time per conversation, so a burst can't make two entries.
  perform pg_advisory_xact_lock(hashtext('fv_message_bell:' || p_conversation_id::text));

  select count(*) into v_n
    from messages m
   where m.conversation_id = p_conversation_id
     and not m.from_photographer
     and m.deleted_at is null
     and m.created_at > coalesce(c.photographer_read_at, '-infinity'::timestamptz);
  if v_n = 0 then return; end if;

  v_name := coalesce(nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), ''),
                     nullif(btrim(c.visitor_name), ''), 'A client');
  v_title := v_name || case when v_n = 1 then ' sent a message' else ' sent ' || v_n || ' messages' end;
  v_body := 'Messages · ' || coalesce(nullif(btrim(c.session_name), ''), 'Conversation');

  select n.id into v_notif
    from notifications n
   where n.photographer_id = c.photographer_id and n.type = 'message' and n.url = v_url
   order by n.created_at desc
   limit 1;

  if v_notif is not null then
    update notifications
       set title = v_title, body = v_body, created_at = now(), read_at = null
     where id = v_notif;
  else
    insert into notifications (photographer_id, type, title, body, url)
    values (c.photographer_id, 'message', v_title, v_body, v_url);
  end if;
end $$;

create or replace function public.fv_message_notify_trg()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if new.deleted_at is null then
      if not new.from_photographer then
        perform fv_note_message(new.conversation_id);
      else
        -- The studio answered, so the bell entry has been dealt with.
        update notifications n
           set read_at = now()
          from conversations c
         where c.id = new.conversation_id
           and n.photographer_id = c.photographer_id
           and n.type = 'message'
           and n.url = '/messages/' || new.conversation_id::text
           and n.read_at is null;
      end if;
    end if;
  exception when others then
    raise warning 'Message notification failed: %', sqlerrm;
  end;
  return null;
end $$;

revoke all on function public.fv_note_message(uuid) from public, anon, authenticated;
revoke all on function public.fv_message_notify_trg() from public, anon, authenticated;
grant execute on function public.fv_note_message(uuid) to service_role;

drop trigger if exists fv_messages_notify on public.messages;
create trigger fv_messages_notify
  after insert on public.messages
  for each row execute function public.fv_message_notify_trg();

-- 5. reading a conversation also clears its bell entry
create or replace function public.photographer_mark_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update conversations set photographer_read_at = now()
   where id = p_conversation_id and photographer_id = auth.uid();
  if found then
    update notifications
       set read_at = now()
     where photographer_id = auth.uid() and type = 'message'
       and url = '/messages/' || p_conversation_id::text and read_at is null;
  end if;
end $$;

-- 6. push, one per quiet burst
create or replace function public.flush_message_batches()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  g record;
  v_name text;
  v_session text;
  v_body text;
  v_closed integer := 0;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';

  for g in
    select m.conversation_id, c.photographer_id, c.photographer_read_at, c.client_id, c.visitor_name, c.session_id,
           array_agg(m.id) as ids,
           count(*) filter (where m.deleted_at is null) as n,
           max(m.created_at) as last_at,
           (array_agg(m.body order by m.created_at desc) filter (where m.deleted_at is null))[1] as last_body,
           coalesce(bool_or(p.messages), true) as push_on
      from messages m
      join conversations c on c.id = m.conversation_id
      left join push_notification_preferences p on p.photographer_id = c.photographer_id
     where not m.from_photographer and m.pushed_at is null
     group by m.conversation_id, c.photographer_id, c.photographer_read_at, c.client_id, c.visitor_name, c.session_id
    having max(m.created_at) < now() - interval '1 minute'
  loop
    if g.push_on and v_secret is not null and g.n > 0
       and (g.photographer_read_at is null or g.photographer_read_at < g.last_at) then
      select coalesce(nullif(btrim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), ''),
                      nullif(btrim(g.visitor_name), ''), 'A client')
        into v_name
        from (select 1) x left join clients cl on cl.id = g.client_id;
      select s.name into v_session from sessions s where s.id = g.session_id;
      v_body := case when g.n = 1 then left(g.last_body, 100)
                     else g.n || ' new messages · ' || left(g.last_body, 80) end;
      begin
        perform net.http_post(
          url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-activity-push',
          headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
          body := jsonb_build_object(
            'mode', 'message',
            'photographerId', g.photographer_id,
            'title', v_name || case when v_session is not null then ' · ' || v_session else '' end,
            'body', v_body,
            'url', '/messages/' || g.conversation_id::text
          )
        );
      exception when others then
        raise warning 'Message push failed: %', sqlerrm;
      end;
    end if;
    update messages set pushed_at = now() where id = any(g.ids);
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function public.flush_message_batches() from public, anon, authenticated;
grant execute on function public.flush_message_batches() to service_role;

-- 7. the "stop these emails" link (visitors, no sign-in)
create or replace function public.stop_message_reply_emails(p_unsubscribe text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session text;
begin
  if p_unsubscribe is null or length(p_unsubscribe) < 16 then
    return json_build_object('ok', false);
  end if;
  update conversations set client_emails_off = true where unsubscribe_token = p_unsubscribe;
  if not found then
    return json_build_object('ok', false);
  end if;
  select s.name into v_session
    from conversations c left join sessions s on s.id = c.session_id
   where c.unsubscribe_token = p_unsubscribe;
  return json_build_object('ok', true, 'session_name', v_session);
end $$;

revoke all on function public.stop_message_reply_emails(text) from public;
grant execute on function public.stop_message_reply_emails(text) to anon, authenticated, service_role;

-- 8. reply emails, one per quiet conversation
create or replace function public.flush_message_replies()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  g record;
  c record;
  v_visible uuid[];
  v_closed integer := 0;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';

  for g in
    select m.conversation_id, array_agg(m.id) as ids, max(m.created_at) as last_reply
      from messages m
     where m.from_photographer and m.reply_emailed_at is null
     group by m.conversation_id
    having max(m.created_at) < now() - interval '10 minutes'
  loop
    select array_agg(m.id order by m.created_at) into v_visible
      from messages m where m.id = any(g.ids) and m.deleted_at is null;
    select cv.source, cv.client_emails_off, cv.client_read_at into c
      from conversations cv where cv.id = g.conversation_id;

    if v_secret is not null and v_visible is not null and found
       and c.source = 'portal' and not c.client_emails_off
       and (c.client_read_at is null or c.client_read_at < g.last_reply) then
      begin
        perform net.http_post(
          url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-message-replies',
          headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
          body := jsonb_build_object('conversationId', g.conversation_id, 'messageIds', to_jsonb(v_visible))
        );
      exception when others then
        raise warning 'Message reply email failed: %', sqlerrm;
      end;
    end if;

    update messages set reply_emailed_at = now() where id = any(g.ids);
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function public.flush_message_replies() from public, anon, authenticated;
grant execute on function public.flush_message_replies() to service_role;

-- Schedules (live only; skipped where pg_cron isn't installed).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'flush-message-batches') then
      perform cron.unschedule('flush-message-batches');
    end if;
    perform cron.schedule('flush-message-batches', '* * * * *', 'select public.flush_message_batches();');
    if exists (select 1 from cron.job where jobname = 'flush-message-replies') then
      perform cron.unschedule('flush-message-replies');
    end if;
    perform cron.schedule('flush-message-replies', '* * * * *', 'select public.flush_message_replies();');
  end if;
end $$;

commit;

-- -- Rollback ------------------------------------------------------------
--   select cron.unschedule('flush-message-batches');
--   select cron.unschedule('flush-message-replies');
--   drop trigger if exists fv_messages_notify on public.messages;
--   drop function if exists public.fv_message_notify_trg();
--   drop function if exists public.fv_note_message(uuid);
--   drop function if exists public.flush_message_batches();
--   drop function if exists public.flush_message_replies();
--   drop function if exists public.stop_message_reply_emails(text);
--   (re-run 157's photographer_mark_read to restore the old version)
--   alter table public.messages drop column if exists pushed_at;
--   alter table public.conversations drop column if exists client_emails_off, drop column if exists unsubscribe_token;
--   alter table public.bell_notification_preferences drop column if exists messages;
--   alter table public.push_notification_preferences drop column if exists messages;
