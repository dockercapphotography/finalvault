-- 128_ai_tagging_premium.sql
-- v1.7.0 step 3c: AI tag suggestions need a premium plan AND the admin switch.
--
-- Decided with Nick (Dec 13): the Pose Library is for every plan, but AI tag
-- suggestions are premium-only, and on top of that an admin switches them on
-- per account by hand (photographer_features 'ai_tag_suggestions', 122).
-- Both must be true. If an account's plan drops below premium, AI stops even
-- with the switch left on.
--
--   1. ai_request_allowed -- what the r2-worker asks before every AI call --
--      now also requires photographer_has_premium_access() (the same check
--      the Website uses: the account's storage tier has
--      allow_premium_features). Signature and grants unchanged.
--   2. get_my_ai_tagging_access() -- for the app, so the "Suggest tags"
--      button only shows when it would work. Returns the signed-in
--      photographer's switch, plan and the combined answer. The worker still
--      enforces it; this only decides what to show.
--
-- Run after: 127_mobile_nav_poses.sql

begin;

create or replace function public.ai_request_allowed(p_photographer_id uuid, p_feature text, p_daily_cap integer)
returns boolean language sql stable security definer set search_path = public as $$
  select photographer_has_feature(p_photographer_id, p_feature)
     and photographer_has_premium_access(p_photographer_id)
     and (select count(*) from ai_usage_log
           where photographer_id = p_photographer_id and feature = p_feature
             and created_at > now() - interval '24 hours') < p_daily_cap
$$;

revoke all on function public.ai_request_allowed(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.ai_request_allowed(uuid, text, integer) to service_role;

create or replace function public.get_my_ai_tagging_access()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'switched_on', photographer_has_feature(auth.uid(), 'ai_tag_suggestions'),
    'premium',     photographer_has_premium_access(auth.uid()),
    'allowed',     photographer_has_feature(auth.uid(), 'ai_tag_suggestions')
                   and photographer_has_premium_access(auth.uid())
  )
$$;

revoke all on function public.get_my_ai_tagging_access() from public, anon;
grant execute on function public.get_my_ai_tagging_access() to authenticated;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- begin;
-- drop function if exists public.get_my_ai_tagging_access();
-- create or replace function public.ai_request_allowed(p_photographer_id uuid, p_feature text, p_daily_cap integer)
-- returns boolean language sql stable security definer set search_path = public as $$
--   select photographer_has_feature(p_photographer_id, p_feature)
--      and (select count(*) from ai_usage_log
--            where photographer_id = p_photographer_id and feature = p_feature
--              and created_at > now() - interval '24 hours') < p_daily_cap
-- $$;
-- commit;
