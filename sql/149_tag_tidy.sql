-- 149: Tag tidy-up (v1.7.1).
--
--   1. pose_tag_dismissals -- clusters of tags the photographer marked "Not
--      duplicates" in Tidy up. One row per cluster; the signature is the
--      cluster's tags, sorted and joined, so a cluster that gains or loses a
--      tag comes back for another look. Owner-only.
--   2. rename_pose_tag and delete_pose_tag (from 122) now also clean the AI's
--      pending new-tag ideas (suggested_new_tags and the group hints in
--      suggested_new_tag_groups). Before, a tag merged or deleted here could
--      come back when someone accepted an old suggestion for it.
--
-- Run after: 148_new_tag_groups.sql
--
-- Rollback:
--   drop table if exists public.pose_tag_dismissals;
--   (then run the rename_pose_tag / delete_pose_tag section of
--    122_pose_library.sql again to put the old versions back.)

begin;

-- ── 1. "Not duplicates" memory ───────────────────────────────────────────
create table if not exists public.pose_tag_dismissals (
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  signature       text not null check (length(signature) between 1 and 2000),
  created_at      timestamptz not null default now(),
  primary key (photographer_id, signature)
);

revoke all on public.pose_tag_dismissals from public, anon;
grant select, insert, update, delete on public.pose_tag_dismissals to authenticated, service_role;
alter table public.pose_tag_dismissals enable row level security;

drop policy if exists "Photographers manage own tag dismissals" on public.pose_tag_dismissals;
create policy "Photographers manage own tag dismissals" on public.pose_tag_dismissals
  for all to authenticated using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());

-- ── 2. Rename / merge ────────────────────────────────────────────────────
create or replace function public.rename_pose_tag(p_old text, p_new text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_old text := lower(btrim(p_old));
  v_new text := lower(btrim(p_new));
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  if v_new = '' or length(v_new) > 60 then
    raise exception 'Tag must be 1-60 characters' using errcode = 'check_violation';
  end if;
  if v_old = v_new then return; end if;
  if exists (select 1 from pose_tag_vocabulary where photographer_id = v_uid and tag = v_new) then
    delete from pose_tag_vocabulary where photographer_id = v_uid and tag = v_old;
  else
    update pose_tag_vocabulary set tag = v_new where photographer_id = v_uid and tag = v_old;
  end if;
  update pose_library_images
     set tags = (select coalesce(array_agg(distinct t order by t), '{}')
                   from unnest(array_replace(tags, v_old, v_new)) t),
         suggested_tags = (select coalesce(array_agg(distinct t order by t), '{}')
                             from unnest(array_replace(suggested_tags, v_old, v_new)) t),
         suggested_new_tags = (select coalesce(array_agg(distinct t order by t), '{}')
                                 from unnest(array_replace(suggested_new_tags, v_old, v_new)) t),
         -- the group hint moves to the new name (unless it has its own) and
         -- the old name's hint goes
         suggested_new_tag_groups =
           case when jsonb_typeof(suggested_new_tag_groups) = 'object' then
             case when suggested_new_tag_groups ? v_old and not suggested_new_tag_groups ? v_new
                  then (suggested_new_tag_groups - v_old) || jsonb_build_object(v_new, suggested_new_tag_groups -> v_old)
                  else suggested_new_tag_groups - v_old end
           else suggested_new_tag_groups end
   where photographer_id = v_uid
     and (v_old = any(tags) or v_old = any(suggested_tags) or v_old = any(suggested_new_tags)
          or (jsonb_typeof(suggested_new_tag_groups) = 'object' and suggested_new_tag_groups ? v_old));
end $$;

-- ── 3. Delete ────────────────────────────────────────────────────────────
create or replace function public.delete_pose_tag(p_tag text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_tag text := lower(btrim(p_tag));
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  delete from pose_tag_vocabulary where photographer_id = v_uid and tag = v_tag;
  update pose_library_images
     set tags = array_remove(tags, v_tag),
         suggested_tags = array_remove(suggested_tags, v_tag),
         suggested_new_tags = array_remove(suggested_new_tags, v_tag),
         suggested_new_tag_groups =
           case when jsonb_typeof(suggested_new_tag_groups) = 'object'
                then suggested_new_tag_groups - v_tag else suggested_new_tag_groups end
   where photographer_id = v_uid
     and (v_tag = any(tags) or v_tag = any(suggested_tags) or v_tag = any(suggested_new_tags)
          or (jsonb_typeof(suggested_new_tag_groups) = 'object' and suggested_new_tag_groups ? v_tag));
end $$;

revoke all on function public.rename_pose_tag(text, text) from public, anon;
grant execute on function public.rename_pose_tag(text, text) to authenticated;
revoke all on function public.delete_pose_tag(text) from public, anon;
grant execute on function public.delete_pose_tag(text) to authenticated;

commit;
