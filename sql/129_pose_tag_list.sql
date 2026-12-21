-- 129_pose_tag_list.sql
-- v1.7.0 step 3d: the Tag list tab.
-- Run after 128_ai_tagging_premium.sql.
--
-- 1. Tags typed on a pose that aren't in the photographer's tag list are
--    added to it, in a group called "Other" (made when first needed), so
--    the Tag list shows every tag in use. Nothing happens for a
--    photographer whose list hasn't been set up yet: the starter list is
--    only added when there are no groups at all, so making "Other" early
--    would stop it.
-- 2. Tags already on poses but missing from the list are added the same
--    way, once, below.
-- 3. delete_pose_tag_group(): delete a group and either move its tags to
--    another group or remove them from every pose. The last group can't be
--    deleted (an empty list would be refilled with the starter tags).
--
-- Everything else on the Tag list (renaming, reordering, moving a tag to
-- another group, definitions, manual only, single choice, new tags and
-- groups) is ordinary updates under the existing owner-only policies, plus
-- rename_pose_tag / delete_pose_tag from 122.
--
-- Rollback:
--   drop trigger if exists pose_tags_into_vocabulary_ins on public.pose_library_images;
--   drop trigger if exists pose_tags_into_vocabulary_upd on public.pose_library_images;
--   drop function if exists public.pose_tags_into_vocabulary();
--   drop function if exists public.pose_other_tag_group(uuid);
--   drop function if exists public.delete_pose_tag_group(uuid, uuid);
--   (tags added to "Other" stay; they are ordinary tags.)

-- ── 1. "Other" group ─────────────────────────────────────────────────────
-- Finds the photographer's "Other" group (any capitalisation) or makes it
-- at the end of the list. Internal: only the trigger and backfill call it.
create or replace function public.pose_other_tag_group(p_photographer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id from pose_tag_groups
   where photographer_id = p_photographer_id and lower(btrim(name)) = 'other';
  if v_id is not null then return v_id; end if;
  insert into pose_tag_groups (photographer_id, name, sort_order)
  values (p_photographer_id, 'Other',
          (select coalesce(max(sort_order), 0) + 1 from pose_tag_groups where photographer_id = p_photographer_id))
  on conflict (photographer_id, (lower(btrim(name)))) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from pose_tag_groups
     where photographer_id = p_photographer_id and lower(btrim(name)) = 'other';
  end if;
  return v_id;
end $$;
revoke all on function public.pose_other_tag_group(uuid) from public, anon, authenticated;

-- ── 2. New tags on a pose join the tag list ──────────────────────────────
create or replace function public.pose_tags_into_vocabulary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_missing text[];
  v_group uuid;
  v_base integer;
begin
  select array_agg(distinct t order by t) into v_missing
    from unnest(new.tags) t
   where t = lower(btrim(t)) and length(t) between 1 and 60
     and not exists (select 1 from pose_tag_vocabulary v
                      where v.photographer_id = new.photographer_id and v.tag = t);
  if v_missing is null then return null; end if;
  -- List not set up yet: leave it to seed_pose_tag_vocabulary.
  if not exists (select 1 from pose_tag_groups where photographer_id = new.photographer_id) then
    return null;
  end if;
  v_group := pose_other_tag_group(new.photographer_id);
  select coalesce(max(sort_order), 0) into v_base from pose_tag_vocabulary where group_id = v_group;
  insert into pose_tag_vocabulary (photographer_id, group_id, tag, sort_order)
  select new.photographer_id, v_group, t, v_base + ord
    from unnest(v_missing) with ordinality as m(t, ord)
  on conflict (photographer_id, tag) do nothing;
  return null;
end $$;
revoke all on function public.pose_tags_into_vocabulary() from public, anon, authenticated;

drop trigger if exists pose_tags_into_vocabulary_ins on public.pose_library_images;
create trigger pose_tags_into_vocabulary_ins
  after insert on public.pose_library_images
  for each row when (cardinality(new.tags) > 0)
  execute function public.pose_tags_into_vocabulary();

drop trigger if exists pose_tags_into_vocabulary_upd on public.pose_library_images;
create trigger pose_tags_into_vocabulary_upd
  after update of tags on public.pose_library_images
  for each row when (new.tags is distinct from old.tags)
  execute function public.pose_tags_into_vocabulary();

-- ── 3. Delete a group ────────────────────────────────────────────────────
-- p_move_to: a group to move the tags into. Null removes the group's tags
-- from the list and from every pose (tags and suggestions). Returns how
-- many tags were moved or removed. Runs as the caller, so it only ever
-- sees the caller's own groups and poses.
create or replace function public.delete_pose_tag_group(p_group_id uuid, p_move_to uuid default null)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tags text[];
  v_base integer;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from pose_tag_groups where id = p_group_id and photographer_id = v_uid) then
    raise exception 'Group not found' using errcode = 'no_data_found';
  end if;
  if (select count(*) from pose_tag_groups where photographer_id = v_uid) <= 1 then
    raise exception 'Keep at least one group' using errcode = 'check_violation';
  end if;

  select coalesce(array_agg(tag), '{}') into v_tags
    from pose_tag_vocabulary where group_id = p_group_id and photographer_id = v_uid;

  if p_move_to is not null then
    if p_move_to = p_group_id then
      raise exception 'Choose a different group' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from pose_tag_groups where id = p_move_to and photographer_id = v_uid) then
      raise exception 'Group not found' using errcode = 'no_data_found';
    end if;
    select coalesce(max(sort_order), 0) into v_base from pose_tag_vocabulary where group_id = p_move_to;
    update pose_tag_vocabulary v
       set group_id = p_move_to, sort_order = v_base + r.rn
      from (select x.id, row_number() over (order by x.sort_order, x.tag) as rn
              from pose_tag_vocabulary x where x.group_id = p_group_id and x.photographer_id = v_uid) r
     where v.id = r.id;
  else
    update pose_library_images
       set tags = array(select t from unnest(tags) t where t <> all (v_tags)),
           suggested_tags = array(select t from unnest(suggested_tags) t where t <> all (v_tags))
     where photographer_id = v_uid and (tags && v_tags or suggested_tags && v_tags);
  end if;

  delete from pose_tag_groups where id = p_group_id and photographer_id = v_uid;  -- its tags go with it
  return cardinality(v_tags);
end $$;
revoke all on function public.delete_pose_tag_group(uuid, uuid) from public, anon;
grant execute on function public.delete_pose_tag_group(uuid, uuid) to authenticated;

-- ── 4. One-off: tags already on poses join the list ──────────────────────
do $$
declare
  r record;
  v_group uuid;
  v_base integer;
begin
  for r in
    select i.photographer_id, array_agg(distinct t order by t) as missing
      from pose_library_images i, unnest(i.tags) t
     where t = lower(btrim(t)) and length(t) between 1 and 60
       and exists (select 1 from pose_tag_groups g where g.photographer_id = i.photographer_id)
       and not exists (select 1 from pose_tag_vocabulary v where v.photographer_id = i.photographer_id and v.tag = t)
     group by i.photographer_id
  loop
    v_group := pose_other_tag_group(r.photographer_id);
    select coalesce(max(sort_order), 0) into v_base from pose_tag_vocabulary where group_id = v_group;
    insert into pose_tag_vocabulary (photographer_id, group_id, tag, sort_order)
    select r.photographer_id, v_group, t, v_base + ord
      from unnest(r.missing) with ordinality as m(t, ord)
    on conflict (photographer_id, tag) do nothing;
  end loop;
end $$;
