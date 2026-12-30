-- 176: reply-email delay as a setting (v1.7.3).
--
-- When the studio replies in Messages, the client gets ONE email once the
-- studio has stopped replying for a while (migration 162 hard-coded 10
-- minutes). This makes the wait a setting per photographer:
--
--   1. email_notification_preferences.reply_email_delay_minutes
--      (default 10, allowed 1 to 120; no row = 10)
--   2. flush_message_replies() reads it for the conversation's photographer.
--      Everything else about it is unchanged from 162.
--
-- Account > Notifications > Email Notifications gets the number box.
-- No Edge Function change, nothing to redeploy.
-- Safe to run more than once. Run after: 162_messages_notifications.sql

begin;

-- Live this table already exists (094). The guarded create only matters on a
-- fresh test copy, where 094 is not part of the stub schema.
do $$
begin
  if to_regclass('public.email_notification_preferences') is null then
    create table public.email_notification_preferences (
      photographer_id uuid primary key references public.photographers(id) on delete cascade,
      testimonial boolean not null default true,
      updated_at timestamptz not null default now()
    );
    alter table public.email_notification_preferences enable row level security;
    create policy "Photographers manage own email notification preferences"
      on public.email_notification_preferences for all
      using (photographer_id = (select auth.uid()))
      with check (photographer_id = (select auth.uid()));
  end if;
end $$;

-- 1. the setting
alter table public.email_notification_preferences
  add column if not exists reply_email_delay_minutes integer not null default 10;

alter table public.email_notification_preferences
  drop constraint if exists reply_email_delay_minutes_range;
alter table public.email_notification_preferences
  add constraint reply_email_delay_minutes_range check (reply_email_delay_minutes between 1 and 120);

-- 2. the job: same as 162, but the quiet time comes from the setting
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
      join conversations cv on cv.id = m.conversation_id
      left join email_notification_preferences ep on ep.photographer_id = cv.photographer_id
     where m.from_photographer and m.reply_emailed_at is null
     group by m.conversation_id, ep.reply_email_delay_minutes
    having max(m.created_at) < now() - make_interval(mins => coalesce(ep.reply_email_delay_minutes, 10))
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

commit;
