-- 181_gallery_comment_push_batches.sql
-- v1.7.3: gallery comments use the quiet-window push, not an instant one.
--
-- Before: every client comment on a photo sent a push the moment it was
-- written (notify_gallery_activity_push, sql/077). Now a client's comments in
-- one gallery are one batch: once that person has been quiet for the
-- photographer's activity_batch_minutes (5 without a setting), ONE push goes
-- out ("Casey: "Love this one"" for a single comment, "Casey left 3 comments"
-- for more). It opens the gallery's conversation in Messages. The push is
-- still gated by the photographer's existing "comment" push setting.
-- The bell is unchanged (it reads the activity feed directly).
--
--   1. gallery_comments.push_sent_at (existing comments count as handled)
--   2. notify_gallery_activity_push(): comments no longer push from here
--   3. flush_gallery_comment_batches(): closes quiet batches, sends the push
--      through send-activity-push's existing 'message' mode (no redeploy)
--   4. pg_cron job flush-gallery-comment-batches, every minute
--
-- Safe to run more than once. Run after: 180_gallery_comment_threads.sql.

-- ── 1. column ──────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.gallery_comments') is not null
     and not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'gallery_comments' and column_name = 'push_sent_at') then
    alter table public.gallery_comments add column push_sent_at timestamptz;
    update public.gallery_comments set push_sent_at = now();
  end if;
end $$;

do $$
begin
  if to_regclass('public.gallery_comments') is not null then
    create index if not exists gallery_comments_push_open_idx
      on public.gallery_comments (gallery_id, viewer_id) where push_sent_at is null;
  end if;
end $$;

-- ── 2. no instant push for comments ─────────────────────────────────
create or replace function public.notify_gallery_activity_push()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- Favorites and downloads are batched by flush_activity_batches(); comments
  -- are batched by flush_gallery_comment_batches() (sql/181). Nothing is sent
  -- from here. pushed_at only records that the row was considered.
  if new.action = 'comment' then
    update gallery_activity_log set pushed_at = now() where id = new.id;
  end if;
  return new;
end;
$function$;

-- ── 3. closing batches and sending the push ───────────────────────────
create or replace function public.flush_gallery_comment_batches()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_secret text;
  g record;
  v_name text;
  v_body text;
  v_closed int := 0;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'activity_push_secret';

  for g in
    select c.gallery_id, c.viewer_id, gl.photographer_id, gl.title,
           array_agg(c.id order by c.created_at) as ids,
           count(*) as n,
           (array_agg(c.body order by c.created_at desc))[1] as last_body,
           coalesce(bool_or(p.comment), false) as push_on
      from gallery_comments c
      join galleries gl on gl.id = c.gallery_id
      left join push_notification_preferences p on p.photographer_id = gl.photographer_id
     where c.push_sent_at is null and c.viewer_id is not null and c.deleted_at is null
     group by c.gallery_id, c.viewer_id, gl.photographer_id, gl.title, p.activity_batch_minutes
    having max(c.created_at) < now() - make_interval(mins => coalesce(p.activity_batch_minutes, 5))
  loop
    if g.push_on and v_secret is not null then
      select nullif(btrim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), '') into v_name
        from gallery_viewers v
        join clients cl on cl.photographer_id = g.photographer_id and lower(btrim(cl.email)) = lower(btrim(v.email))
       where v.id = g.viewer_id and v.email is not null
       limit 1;
      if v_name is null then
        select coalesce(nullif(btrim(v.display_name), ''), v.email, 'A client') into v_name from gallery_viewers v where v.id = g.viewer_id;
      end if;
      v_name := coalesce(v_name, 'A client');
      v_body := case when g.n = 1
        then v_name || ': "' || case when length(btrim(g.last_body)) > 60 then rtrim(left(btrim(g.last_body), 60)) || '…' else btrim(g.last_body) end || '"'
        else v_name || ' left ' || g.n || ' comments' end;
      begin
        perform net.http_post(
          url := 'https://imukbaawmtmctfqchxdx.supabase.co/functions/v1/send-activity-push',
          headers := jsonb_build_object('Content-Type', 'application/json', 'X-Activity-Push-Secret', v_secret),
          body := jsonb_build_object(
            'mode', 'message',
            'photographerId', g.photographer_id,
            'title', coalesce(nullif(btrim(g.title), ''), 'A gallery'),
            'body', v_body,
            'url', '/messages/gallery:' || g.gallery_id
          )
        );
      exception when others then
        raise warning 'Gallery comment push failed: %', sqlerrm;
      end;
    end if;
    update gallery_comments set push_sent_at = now() where id = any(g.ids);
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function public.flush_gallery_comment_batches() from public, anon, authenticated;
grant execute on function public.flush_gallery_comment_batches() to service_role;

-- ── 4. schedule (live only; skipped where pg_cron isn't installed) ─────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'flush-gallery-comment-batches') then
      perform cron.unschedule('flush-gallery-comment-batches');
    end if;
    perform cron.schedule('flush-gallery-comment-batches', '* * * * *', 'select public.flush_gallery_comment_batches();');
  end if;
end $$;

-- Rollback (puts the instant push back exactly as sql/077 had it):
-- select cron.unschedule('flush-gallery-comment-batches');
-- drop function if exists public.flush_gallery_comment_batches();
-- alter table public.gallery_comments drop column if exists push_sent_at;
-- then re-run the notify_gallery_activity_push() definition from sql/077.
