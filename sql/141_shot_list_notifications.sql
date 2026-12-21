-- 141_shot_list_notifications.sql
-- v1.7.0 step 7b: bell and push notifications for shot lists (Dec 16).
--
-- When someone on a shot list favorites a pose, comments (including
-- answering another client) or adds a photo, the photographer hears about
-- it. Their own replies don't count. Everything one person does on one
-- list is batched:
--
--   * Bell: ONE entry per person per list per batch, updated in place as
--     more happens ("Emma favorited 3 poses and left 2 comments"). Each
--     update moves it to the top and makes it unread again. The bell hears
--     the UPDATE through Realtime (notifications is already published).
--   * Push: ONE push per batch, once that person has been quiet for the
--     photographer's activity_batch_minutes (the same setting gallery
--     favorites use, 077). flush_shot_list_batches() runs every minute.
--     After that, new activity starts a new bell entry and a new batch.
--
--   1. shot_list column on bell_notification_preferences and
--      push_notification_preferences (both on by default)
--   2. shot_list_activity: one row per event, the batch bookkeeping (no
--      client access; service role and the functions below only)
--   3. fv_shot_list_activity_summary / fv_note_shot_list_activity: record an
--      event and write the bell entry
--   4. triggers on shot_list_favorites, shot_list_comments, shot_list_items
--   5. flush_shot_list_batches(): closes quiet batches and sends the push
--      through send-activity-push (mode 'shot_list'), with the same
--      activity_push_secret as gallery activity
--   6. pg_cron job flush-shot-list-batches, every minute
--
-- Notification errors never stop the favorite, comment or upload itself.
-- Requires: send-activity-push redeployed with the 'shot_list' mode.
-- Safe to run more than once. Run after: 140_shot_list_emails.sql.

-- ── 1. preferences ────────────────────────────────────────────────────
alter table bell_notification_preferences add column if not exists shot_list boolean not null default true;
alter table push_notification_preferences add column if not exists shot_list boolean not null default true;

-- ── 2. the event log ──────────────────────────────────────────────────
create table if not exists shot_list_activity (
  id uuid primary key default gen_random_uuid(),
  shot_list_id uuid not null references session_shot_lists(id) on delete cascade,
  photographer_id uuid not null references photographers(id) on delete cascade,
  viewer_id uuid not null references shot_list_viewers(id) on delete cascade,
  kind text not null check (kind in ('favorite', 'comment', 'upload')),
  item_id uuid,
  occurred_at timestamptz not null default now(),
  notification_id uuid references notifications(id) on delete set null,
  pushed_at timestamptz
);
create index if not exists shot_list_activity_open_idx
  on shot_list_activity (shot_list_id, viewer_id) where pushed_at is null;

alter table shot_list_activity enable row level security;
revoke all on shot_list_activity from anon, authenticated;
grant all on shot_list_activity to service_role;

-- ── 3. recording an event ─────────────────────────────────────────────
-- "Emma favorited 3 poses, left 2 comments and added a photo" for the open
-- batch of one person on one list. Favorites count each pose once.
create or replace function public.fv_shot_list_activity_summary(p_list uuid, p_viewer uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_photographer uuid;
  v_email text;
  v_display text;
  v_name text;
  v_fav int;
  v_com int;
  v_up int;
  v_parts text[] := '{}';
begin
  select l.photographer_id into v_photographer from session_shot_lists l where l.id = p_list;
  select v.email, v.display_name into v_email, v_display from shot_list_viewers v where v.id = p_viewer;
  -- The photographer's own client name beats what the visitor typed.
  select nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), '') into v_name
    from clients c
   where c.photographer_id = v_photographer and v_email is not null and lower(btrim(c.email)) = lower(btrim(v_email))
   limit 1;
  v_name := coalesce(v_name, nullif(btrim(v_display), ''), v_email, 'Someone');

  select count(distinct a.item_id) filter (where a.kind = 'favorite'),
         count(*) filter (where a.kind = 'comment'),
         count(*) filter (where a.kind = 'upload')
    into v_fav, v_com, v_up
    from shot_list_activity a
   where a.shot_list_id = p_list and a.viewer_id = p_viewer and a.pushed_at is null;

  if v_fav > 0 then v_parts := v_parts || ('favorited ' || v_fav || case when v_fav = 1 then ' pose' else ' poses' end); end if;
  if v_com > 0 then v_parts := v_parts || case when v_com = 1 then 'left a comment' else 'left ' || v_com || ' comments' end; end if;
  if v_up > 0 then v_parts := v_parts || case when v_up = 1 then 'added a photo' else 'added ' || v_up || ' photos' end; end if;
  if cardinality(v_parts) = 0 then return null; end if;

  return v_name || ' ' || case cardinality(v_parts)
    when 1 then v_parts[1]
    when 2 then v_parts[1] || ' and ' || v_parts[2]
    else v_parts[1] || ', ' || v_parts[2] || ' and ' || v_parts[3]
  end;
end $$;

revoke all on function public.fv_shot_list_activity_summary(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fv_shot_list_activity_summary(uuid, uuid) to service_role;

create or replace function public.fv_note_shot_list_activity(p_list uuid, p_viewer uuid, p_kind text, p_item uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
  v_notif uuid;
  v_title text;
  v_body text;
begin
  if p_viewer is null then return; end if;
  select sl.id, sl.photographer_id, sl.session_id, s.name as session_name into l
    from session_shot_lists sl join sessions s on s.id = sl.session_id
   where sl.id = p_list;
  if not found then return; end if;

  -- One writer at a time per person per list, so a burst can't make two entries.
  perform pg_advisory_xact_lock(hashtext('fv_shot_list_activity:' || p_list::text || ':' || p_viewer::text));

  select a.notification_id into v_notif
    from shot_list_activity a
   where a.shot_list_id = p_list and a.viewer_id = p_viewer and a.pushed_at is null and a.notification_id is not null
   order by a.occurred_at desc
   limit 1;

  insert into shot_list_activity (shot_list_id, photographer_id, viewer_id, kind, item_id)
  values (p_list, l.photographer_id, p_viewer, p_kind, p_item);

  v_title := fv_shot_list_activity_summary(p_list, p_viewer);
  v_body := 'Shot list · ' || coalesce(nullif(btrim(l.session_name), ''), 'Session');

  if v_notif is not null then
    update notifications
       set title = v_title, body = v_body, created_at = now(), read_at = null
     where id = v_notif
    returning id into v_notif;
  end if;
  if v_notif is null then
    insert into notifications (photographer_id, type, title, body, url)
    values (l.photographer_id, 'shot_list_activity', v_title, v_body, '/sessions/' || l.session_id || '#shot-list')
    returning id into v_notif;
  end if;

  update shot_list_activity
     set notification_id = v_notif
   where shot_list_id = p_list and viewer_id = p_viewer and pushed_at is null;
end $$;

revoke all on function public.fv_note_shot_list_activity(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.fv_note_shot_list_activity(uuid, uuid, text, uuid) to service_role;

-- ── 4. triggers ───────────────────────────────────────────────────────
create or replace function public.fv_shot_list_activity_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if tg_table_name = 'shot_list_favorites' then
      perform fv_note_shot_list_activity(new.shot_list_id, new.viewer_id, 'favorite', new.item_id);
    elsif tg_table_name = 'shot_list_comments' then
      -- Clients only: the photographer's own replies have no viewer.
      if new.viewer_id is not null and new.deleted_at is null then
        perform fv_note_shot_list_activity(new.shot_list_id, new.viewer_id, 'comment', new.item_id);
      end if;
    elsif tg_table_name = 'shot_list_items' then
      if new.source = 'client' and new.uploaded_by_viewer_id is not null then
        perform fv_note_shot_list_activity(new.shot_list_id, new.uploaded_by_viewer_id, 'upload', new.id);
      end if;
    end if;
  exception when others then
    raise warning 'Shot list notification failed: %', sqlerrm;
  end;
  return new;
end $$;

revoke all on function public.fv_shot_list_activity_trigger() from public, anon, authenticated;

drop trigger if exists shot_list_favorites_notify on shot_list_favorites;
create trigger shot_list_favorites_notify after insert on shot_list_favorites
  for each row execute function fv_shot_list_activity_trigger();
drop trigger if exists shot_list_comments_notify on shot_list_comments;
create trigger shot_list_comments_notify after insert on shot_list_comments
  for each row execute function fv_shot_list_activity_trigger();
drop trigger if exists shot_list_items_notify on shot_list_items;
create trigger shot_list_items_notify after insert on shot_list_items
  for each row execute function fv_shot_list_activity_trigger();

-- ── 5. closing batches and sending the push ───────────────────────────
-- A batch closes once that person's latest event is older than the
-- photographer's activity_batch_minutes (5 without a preferences row).
-- The push goes out if push is on for shot lists (on without a row); the
-- batch is closed either way, so the next event starts a new bell entry.
create or replace function public.flush_shot_list_batches()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  g record;
  v_summary text;
  v_closed int := 0;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';

  for g in
    select a.shot_list_id, a.viewer_id, a.photographer_id,
           array_agg(a.id) as ids,
           max(a.notification_id::text)::uuid as notification_id,
           coalesce(bool_or(p.shot_list), true) as push_on
      from shot_list_activity a
      left join push_notification_preferences p on p.photographer_id = a.photographer_id
     where a.pushed_at is null
     group by a.shot_list_id, a.viewer_id, a.photographer_id, p.activity_batch_minutes
    having max(a.occurred_at) < now() - make_interval(mins => coalesce(p.activity_batch_minutes, 5))
  loop
    if g.push_on and v_secret is not null then
      v_summary := fv_shot_list_activity_summary(g.shot_list_id, g.viewer_id);
      if v_summary is not null then
        begin
          perform net.http_post(
            url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-activity-push',
            headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
            body := jsonb_build_object(
              'mode', 'shot_list',
              'photographerId', g.photographer_id,
              'title', (select n.body from notifications n where n.id = g.notification_id),
              'body', v_summary,
              'url', (select n.url from notifications n where n.id = g.notification_id)
            )
          );
        exception when others then
          raise warning 'Shot list push failed: %', sqlerrm;
        end;
      end if;
    end if;
    update shot_list_activity set pushed_at = now() where id = any(g.ids);
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function public.flush_shot_list_batches() from public, anon, authenticated;
grant execute on function public.flush_shot_list_batches() to service_role;

-- ── 6. schedule (live only; skipped where pg_cron isn't installed) ─────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'flush-shot-list-batches') then
      perform cron.unschedule('flush-shot-list-batches');
    end if;
    perform cron.schedule('flush-shot-list-batches', '* * * * *', 'select public.flush_shot_list_batches();');
  end if;
end $$;

-- Rollback:
-- select cron.unschedule('flush-shot-list-batches');
-- drop trigger if exists shot_list_favorites_notify on shot_list_favorites;
-- drop trigger if exists shot_list_comments_notify on shot_list_comments;
-- drop trigger if exists shot_list_items_notify on shot_list_items;
-- drop function if exists public.flush_shot_list_batches();
-- drop function if exists public.fv_shot_list_activity_trigger();
-- drop function if exists public.fv_note_shot_list_activity(uuid, uuid, text, uuid);
-- drop function if exists public.fv_shot_list_activity_summary(uuid, uuid);
-- drop table if exists shot_list_activity;
-- alter table bell_notification_preferences drop column if exists shot_list;
-- alter table push_notification_preferences drop column if exists shot_list;
