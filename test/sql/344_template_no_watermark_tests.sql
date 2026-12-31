-- Behaviour tests for 187 (a gallery template set to "No watermark").
-- Fresh copy with every migration applied, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated;

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into gallery_templates (id, photographer_id, name) values
  ('94000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding');

select t_eq('templates are watermarked unless you say otherwise',
  (select no_watermark from gallery_templates where id = '94000000-0000-0000-0000-000000000001'), false);

-- The photographer turns it on for their own template.
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
update gallery_templates set no_watermark = true where id = '94000000-0000-0000-0000-000000000001';
select t_eq('the photographer can set their template to no watermark',
  (select no_watermark from gallery_templates where id = '94000000-0000-0000-0000-000000000001'), true);
reset role;

-- Running 187 again changes nothing.
\i sql/187_template_no_watermark.sql
select t_eq('187 can run twice',
  (select no_watermark from gallery_templates where id = '94000000-0000-0000-0000-000000000001'), true);
