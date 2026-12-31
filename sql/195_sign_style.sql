-- 195_sign_style.sql
-- Order page: fonts, colors and sizes for the printed sign.
--
--   order_pages.sign_style  only what differs from the standard sign:
--     { "font", "size", "bg", "ink", "block", "block_ink", "logo", "blurbs", "pay" }
--
-- Run after: 194_order_receipt_pdf.sql, together with the app update.

begin;

alter table public.order_pages
  add column sign_style jsonb not null default '{}'::jsonb,
  add constraint order_pages_sign_style_check check (jsonb_typeof(sign_style) = 'object' and octet_length(sign_style::text) <= 1000);
grant update (sign_style) on public.order_pages to authenticated;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
--   alter table public.order_pages drop column sign_style;
