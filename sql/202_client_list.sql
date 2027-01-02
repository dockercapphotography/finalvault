-- 202_client_list.sql
--
-- The Clients list in the New UI: what each client has coming up, how many
-- galleries, what they owe, and who only ever bought something at the booth.
--
--   clients.moved_to_clients   a booth buyer the photographer moved to Clients
--   get_client_list(today)     one row per client, as JSON. Runs with the
--                              caller's rights, so it shows only their own.
--
-- A booth buyer: the order page made the client (client and order are written
-- at the same moment), and nothing else happened since: no session, gallery,
-- contract or normal invoice. Someone who was a client before they ordered is
-- never one.
--
-- Safe to run again. Undo:
--   drop function public.get_client_list(date);
--   alter table public.clients drop column moved_to_clients;

begin;

alter table public.clients add column if not exists moved_to_clients boolean not null default false;

create or replace function public.get_client_list(p_today date) returns jsonb
language sql stable set search_path = public as $$
  with money as (
    select t.client_id,
           sum(t.balance_due) filter (where t.status = 'sent' and t.balance_due > 0) as owes,
           bool_or(t.is_overdue) as overdue,
           sum(t.amount_paid) filter (where o.invoice_id is not null and t.status <> 'void') as spent,
           bool_or(o.invoice_id is null) as invoiced
      from invoice_totals t left join invoice_orders o on o.invoice_id = t.invoice_id
     where t.client_id is not null
     group by t.client_id
  ), shelves as (
    select gc.client_id, count(*) as n from gallery_clients gc join galleries g on g.id = gc.gallery_id group by gc.client_id
  ), orders as (
    select distinct on (i.client_id) i.client_id, e.name as event, o.placed_at
      from invoice_orders o join invoices i on i.id = o.invoice_id join order_events e on e.id = o.event_id
     where i.client_id is not null
     order by i.client_id, o.placed_at desc
  ), made as (
    select distinct c.id from clients c join invoices i on i.client_id = c.id join invoice_orders o on o.invoice_id = i.id
     where o.placed_at = c.created_at
  ), forms as (
    select distinct on (f.client_id) f.client_id, f.id, s.name as event, b.id as pick,
           b.photos, b.kept, p.sent_at, p.id is not null as in_gallery
      from session_submissions f
      join sessions s on s.id = f.session_id
      left join booth_picks b on b.submission_id = f.id
      left join lateral (select pp.id, pp.sent_at from photo_people pp where pp.submission_id = f.id
                          order by pp.sent_at desc nulls last limit 1) p on true
     where f.client_id is not null
     order by f.client_id, f.submitted_at desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'next', nx.v, 'last', la.v,
           'galleries', coalesce(sh.n, 0),
           'owes', coalesce(m.owes, 0), 'overdue', coalesce(m.overdue, false),
           'event', coalesce(f.event, o.event), 'event_at', o.placed_at,
           'spent', coalesce(m.spent, 0),
           'pick', case when f.pick is not null then jsonb_build_object('id', f.pick, 'kept', f.kept,
                     'photos', (select jsonb_agg(jsonb_build_object('id', x ->> 'id')) from jsonb_array_elements(f.photos) x)) end,
           'in_gallery', coalesce(f.in_gallery, false), 'sent_at', f.sent_at,
           'booth', md.id is not null and not c.moved_to_clients and sh.n is null and not coalesce(m.invoiced, false)
                    and not exists (select 1 from sessions s where s.client_id = c.id)
                    and not exists (select 1 from contracts k where k.client_id = c.id))), '[]'::jsonb)
    from clients c
    left join money m on m.client_id = c.id
    left join shelves sh on sh.client_id = c.id
    left join orders o on o.client_id = c.id
    left join made md on md.id = c.id
    left join forms f on f.client_id = c.id
    left join lateral (select jsonb_build_object('id', s.id, 'name', s.name, 'date', s.session_date) as v from sessions s
                        where s.client_id = c.id and s.status <> 'archived' and s.session_date >= p_today
                        order by s.session_date, s.start_time nulls last limit 1) nx on true
    left join lateral (select jsonb_build_object('id', s.id, 'name', s.name, 'date', s.session_date) as v from sessions s
                        where s.client_id = c.id and (s.session_date is null or s.session_date < p_today)
                        order by s.session_date desc nulls last, s.created_at desc limit 1) la on true
$$;

revoke all on function public.get_client_list(date) from public, anon, authenticated;
grant execute on function public.get_client_list(date) to authenticated;

commit;

notify pgrst, 'reload schema';
