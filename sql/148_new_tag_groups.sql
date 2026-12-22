-- 148: the AI's new tags go into a group it suggests (v1.7.1).
--
-- Until now, accepting a new tag from the AI always put it in "Other".
-- The AI now also suggests one of the photographer's own groups for each
-- new tag (for example bridal -> Occasion). This adds a column to hold that
-- suggestion and teaches the existing "new tags join the tag list" trigger
-- (129) to use it.
--
-- Accepting a suggestion clears it in the same save that adds the tag, so
-- the trigger reads the suggestion from the row as it was BEFORE the save
-- (old). A tag typed by hand, a pose added with tags, an unknown group name
-- or a pick-one group all fall back to "Other" as before. A tag that is
-- already on the list stays where it is.
--
-- Run after: 147_replaced_photo_links.sql. Run it BEFORE deploying the app
-- and the worker, which read and write the new column.
--
-- Rollback:
--   re-run the pose_tags_into_vocabulary() body from 129_pose_tag_list.sql,
--   then:
--   drop function if exists public.pose_tag_group_by_name(uuid, text);
--   alter table public.pose_library_images drop column if exists suggested_new_tag_groups;

begin;

alter table public.pose_library_images
  add column if not exists suggested_new_tag_groups jsonb not null default '{}'::jsonb;

-- The photographer's group with this name (any capitalisation), unless it is
-- pick-one. Internal: only the trigger calls it.
create or replace function public.pose_tag_group_by_name(p_photographer_id uuid, p_name text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from pose_tag_groups
   where photographer_id = p_photographer_id
     and not single_choice
     and lower(btrim(name)) = lower(btrim(p_name))
   limit 1
$$;
revoke all on function public.pose_tag_group_by_name(uuid, text) from public, anon, authenticated;

create or replace function public.pose_tags_into_vocabulary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_missing text[];
  v_hints jsonb := '{}'::jsonb;
  r record;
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
  -- The groups the AI suggested, as they were before this save.
  if tg_op = 'UPDATE' then
    v_hints := coalesce(old.suggested_new_tag_groups, '{}'::jsonb);
  end if;

  for r in select t, ord from unnest(v_missing) with ordinality as m(t, ord) order by ord loop
    v_group := null;
    if jsonb_typeof(v_hints) = 'object' and jsonb_typeof(v_hints -> r.t) = 'string' then
      v_group := pose_tag_group_by_name(new.photographer_id, v_hints ->> r.t);
    end if;
    -- "Other" is only made when a tag really lands there.
    v_group := coalesce(v_group, pose_other_tag_group(new.photographer_id));
    select coalesce(max(sort_order), 0) + 1 into v_base from pose_tag_vocabulary where group_id = v_group;
    insert into pose_tag_vocabulary (photographer_id, group_id, tag, sort_order)
    values (new.photographer_id, v_group, r.t, v_base)
    on conflict (photographer_id, tag) do nothing;
  end loop;
  return null;
end $$;
revoke all on function public.pose_tags_into_vocabulary() from public, anon, authenticated;

commit;
