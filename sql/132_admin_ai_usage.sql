-- 132_admin_ai_usage.sql
-- v1.7.0: AI usage and cost on the Admin page.
-- Run after 131_pose_suggested_description.sql.
--
-- admin_ai_usage(from, to) summarises ai_usage_log for admins only:
-- totals, one row per UTC day (Workers AI's free daily allowance resets at
-- 00:00 UTC) and one row per photographer. Neurons are what Cloudflare
-- bills; a call logged without them is estimated from its tokens at Gemma
-- 4 26B's rates (9,091 neurons per million input tokens, 27,273 per
-- million output tokens) and counted in totals.estimated_calls. Prices are
-- applied in the app.
--
-- Rollback:
--   drop function if exists public.admin_ai_usage(timestamptz, timestamptz);

create or replace function public.admin_ai_usage(p_from timestamptz, p_to timestamptz default now())
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result json;
begin
  if not coalesce(is_admin(), false) then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;

  with calls as (
    select l.photographer_id, l.ok, l.created_at, l.neurons is null as estimated,
           coalesce(l.tokens_in, 0) as tokens_in, coalesce(l.tokens_out, 0) as tokens_out,
           coalesce(l.neurons, coalesce(l.tokens_in, 0) * 9091.0 / 1e6 + coalesce(l.tokens_out, 0) * 27273.0 / 1e6) as neurons
      from ai_usage_log l
     where l.created_at >= p_from and l.created_at < p_to
  )
  select json_build_object(
    'from', p_from,
    'to', p_to,
    'totals', (
      select json_build_object(
        'calls', count(*), 'failed', count(*) filter (where not ok),
        'tokens_in', coalesce(sum(tokens_in), 0), 'tokens_out', coalesce(sum(tokens_out), 0),
        'neurons', coalesce(sum(neurons), 0), 'estimated_calls', count(*) filter (where estimated))
      from calls),
    'by_day', (
      select coalesce(json_agg(d order by d.day desc), '[]'::json)
      from (select (created_at at time zone 'UTC')::date as day,
                   count(*) as calls, count(*) filter (where not ok) as failed,
                   sum(tokens_in) as tokens_in, sum(tokens_out) as tokens_out, sum(neurons) as neurons
              from calls group by 1) d),
    'by_photographer', (
      select coalesce(json_agg(p order by p.neurons desc), '[]'::json)
      from (select c.photographer_id, ph.display_name,
                   count(*) as calls, count(*) filter (where not c.ok) as failed,
                   sum(c.tokens_in) as tokens_in, sum(c.tokens_out) as tokens_out, sum(c.neurons) as neurons,
                   max(c.created_at) as last_used
              from calls c left join photographers ph on ph.id = c.photographer_id
             group by c.photographer_id, ph.display_name) p)
  ) into v_result;
  return v_result;
end $$;

revoke all on function public.admin_ai_usage(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_ai_usage(timestamptz, timestamptz) to authenticated;
