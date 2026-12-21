-- 142_shot_list_reply_emails.sql
-- v1.7.0 step 8b: email clients when the photographer replies (Dec 16).
--
-- When the photographer replies in a shot list conversation (one pose, or
-- the whole list), everyone who commented in that conversation gets an
-- email, once the photographer has stopped replying there for 10 minutes,
-- so a back-and-forth becomes one email per conversation. People are left
-- out when:
--   * they've had the shot list open since the last of those replies
--     (the client page reports this through mark_shot_list_open), or
--   * they turned these emails off with the link in an earlier one, or
--   * the list's link is off (the email's button wouldn't work).
-- Hidden replies aren't sent. Decided with Nick, Dec 15.
--
--   1. shot_list_viewers: last_opened_at, reply_emails_off, unsubscribe_token
--      shot_list_comments: reply_emailed_at (existing replies marked done)
--      shot_list_email_log: kind ('list' for the Send dialog, 'reply')
--   2. mark_shot_list_open(token, viewer)        -- visitors, at most twice a minute
--   3. stop_shot_list_reply_emails(unsubscribe)  -- visitors, from the email's link
--   4. flush_shot_list_replies()                 -- pg_cron, every minute; calls
--      the send-shot-list-replies Edge Function (activity_push_secret)
--
-- Requires: Edge Function send-shot-list-replies, deployed with --no-verify-jwt.
-- Safe to run more than once. Run after: 141_shot_list_notifications.sql.

-- ── 1. columns ────────────────────────────────────────────────────────
alter table shot_list_viewers add column if not exists last_opened_at timestamptz;
alter table shot_list_viewers add column if not exists reply_emails_off boolean not null default false;
alter table shot_list_viewers add column if not exists unsubscribe_token text not null
  default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists shot_list_viewers_unsubscribe_token_key on shot_list_viewers (unsubscribe_token);

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'shot_list_comments' and column_name = 'reply_emailed_at') then
    alter table shot_list_comments add column reply_emailed_at timestamptz;
    -- Replies written before this migration are never emailed.
    update shot_list_comments set reply_emailed_at = now() where photographer_id is not null;
  end if;
end $$;
create index if not exists shot_list_comments_reply_pending_idx
  on shot_list_comments (shot_list_id, item_id) where photographer_id is not null and reply_emailed_at is null;

alter table shot_list_email_log add column if not exists kind text not null default 'list';
alter table shot_list_email_log drop constraint if exists shot_list_email_log_kind_check;
alter table shot_list_email_log add constraint shot_list_email_log_kind_check check (kind in ('list', 'reply'));

-- ── 2. "has it open" ──────────────────────────────────────────────────
create or replace function public.mark_shot_list_open(p_token text, p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update shot_list_viewers v
     set last_opened_at = now()
    from session_shot_lists l
   where v.id = p_viewer_id
     and l.id = v.shot_list_id
     and l.share_token = p_token
     and l.is_active
     and (v.last_opened_at is null or v.last_opened_at < now() - interval '30 seconds');
end $$;

revoke all on function public.mark_shot_list_open(text, uuid) from public;
grant execute on function public.mark_shot_list_open(text, uuid) to anon, authenticated, service_role;

-- ── 3. unsubscribe ────────────────────────────────────────────────────
-- Returns { ok, session_name } so the page can say which shot list.
create or replace function public.stop_shot_list_reply_emails(p_unsubscribe text)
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
  update shot_list_viewers v
     set reply_emails_off = true
   where v.unsubscribe_token = p_unsubscribe;
  if not found then
    return json_build_object('ok', false);
  end if;
  select s.name into v_session
    from shot_list_viewers v
    join session_shot_lists l on l.id = v.shot_list_id
    join sessions s on s.id = l.session_id
   where v.unsubscribe_token = p_unsubscribe;
  return json_build_object('ok', true, 'session_name', v_session);
end $$;

revoke all on function public.stop_shot_list_reply_emails(text) from public;
grant execute on function public.stop_shot_list_reply_emails(text) to anon, authenticated, service_role;

-- ── 4. sending ────────────────────────────────────────────────────────
-- One group per conversation (list + pose, or list + whole list) with
-- replies not yet emailed, once the newest is 10 minutes old. The replies
-- are marked done whether or not anyone was emailed.
create or replace function public.flush_shot_list_replies()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  g record;
  v_viewers uuid[];
  v_visible uuid[];
  v_closed int := 0;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';

  for g in
    select c.shot_list_id, c.item_id, array_agg(c.id) as ids, max(c.created_at) as last_reply
      from shot_list_comments c
     where c.photographer_id is not null and c.reply_emailed_at is null
     group by c.shot_list_id, c.item_id
    having max(c.created_at) < now() - interval '10 minutes'
  loop
    select array_agg(c.id order by c.created_at) into v_visible
      from shot_list_comments c
     where c.id = any(g.ids) and c.deleted_at is null;

    select array_agg(v.id) into v_viewers
      from shot_list_viewers v
      join session_shot_lists l on l.id = v.shot_list_id
     where v.shot_list_id = g.shot_list_id
       and l.is_active
       and v.email is not null and btrim(v.email) <> ''
       and not v.reply_emails_off
       and (v.last_opened_at is null or v.last_opened_at < g.last_reply)
       and exists (select 1 from shot_list_comments k
                    where k.shot_list_id = g.shot_list_id
                      and k.item_id is not distinct from g.item_id
                      and k.viewer_id = v.id
                      and k.deleted_at is null);

    if v_secret is not null and v_visible is not null and v_viewers is not null then
      begin
        perform net.http_post(
          url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-shot-list-replies',
          headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
          body := jsonb_build_object(
            'shotListId', g.shot_list_id,
            'itemId', g.item_id,
            'commentIds', to_jsonb(v_visible),
            'viewerIds', to_jsonb(v_viewers)
          )
        );
      exception when others then
        raise warning 'Shot list reply email failed: %', sqlerrm;
      end;
    end if;

    update shot_list_comments set reply_emailed_at = now() where id = any(g.ids);
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function public.flush_shot_list_replies() from public, anon, authenticated;
grant execute on function public.flush_shot_list_replies() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'flush-shot-list-replies') then
      perform cron.unschedule('flush-shot-list-replies');
    end if;
    perform cron.schedule('flush-shot-list-replies', '* * * * *', 'select public.flush_shot_list_replies();');
  end if;
end $$;

-- Rollback:
-- select cron.unschedule('flush-shot-list-replies');
-- drop function if exists public.flush_shot_list_replies();
-- drop function if exists public.stop_shot_list_reply_emails(text);
-- drop function if exists public.mark_shot_list_open(text, uuid);
-- alter table shot_list_email_log drop constraint if exists shot_list_email_log_kind_check, drop column if exists kind;
-- drop index if exists shot_list_comments_reply_pending_idx;
-- alter table shot_list_comments drop column if exists reply_emailed_at;
-- drop index if exists shot_list_viewers_unsubscribe_token_key;
-- alter table shot_list_viewers drop column if exists unsubscribe_token, drop column if exists reply_emails_off, drop column if exists last_opened_at;
