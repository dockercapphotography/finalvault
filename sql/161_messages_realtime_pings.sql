-- 161: live updates for Messages (Realtime Broadcast from the database).
-- When a message is added, hidden or unhidden, or a conversation is locked or
-- unlocked, the database sends a content-free "ping" on two topics:
--   photographer:<photographer id>   (the studio's open pages and badge)
--   portal:<client portal token>     (that client's open portal pages)
-- Pages that hear a ping read the messages again through the normal,
-- permission-checked functions. No message text travels over Realtime.
-- If Realtime is unavailable, nothing here ever blocks a message: the ping is
-- skipped and the pages fall back to checking every few seconds.

begin;

-- One ping on one topic. Never raises.
create or replace function public.fv_realtime_ping(p_topic text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send('{}'::jsonb, 'ping', p_topic, false);
exception when others then
  null;
end $$;

-- Pings the studio and (for a client's conversation) the client's portal.
create or replace function public.fv_ping_conversation(p_conversation_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_photographer uuid;
  v_token text;
begin
  select c.photographer_id, cl.portal_token into v_photographer, v_token
    from conversations c left join clients cl on cl.id = c.client_id
   where c.id = p_conversation_id;
  if v_photographer is not null then
    perform fv_realtime_ping('photographer:' || v_photographer::text);
  end if;
  if v_token is not null then
    perform fv_realtime_ping('portal:' || v_token);
  end if;
exception when others then
  null;
end $$;

create or replace function public.fv_messages_ping_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform fv_ping_conversation(new.conversation_id);
  return null;
end $$;

create or replace function public.fv_conversations_ping_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform fv_ping_conversation(new.id);
  return null;
end $$;

revoke all on function public.fv_realtime_ping(text) from public, anon, authenticated;
revoke all on function public.fv_ping_conversation(uuid) from public, anon, authenticated;
revoke all on function public.fv_messages_ping_trg() from public, anon, authenticated;
revoke all on function public.fv_conversations_ping_trg() from public, anon, authenticated;

drop trigger if exists fv_messages_ping on public.messages;
create trigger fv_messages_ping
  after insert or update of deleted_at on public.messages
  for each row execute function public.fv_messages_ping_trg();

drop trigger if exists fv_conversations_ping on public.conversations;
create trigger fv_conversations_ping
  after update of closed_at on public.conversations
  for each row when (old.closed_at is distinct from new.closed_at)
  execute function public.fv_conversations_ping_trg();

commit;

-- -- Rollback ------------------------------------------------------------
--   drop trigger if exists fv_messages_ping on public.messages;
--   drop trigger if exists fv_conversations_ping on public.conversations;
--   drop function if exists public.fv_messages_ping_trg();
--   drop function if exists public.fv_conversations_ping_trg();
--   drop function if exists public.fv_ping_conversation(uuid);
--   drop function if exists public.fv_realtime_ping(text);
