-- 194_order_receipt_pdf.sql
-- Order page: PDF receipts.
--
--   send_order_receipt  takes the PDF (base64, made in the browser) and
--     attaches it to the email
--   get_order  also returns the event, invoice number, the logo for light
--     backgrounds and when and how it was paid, for the receipt the customer
--     can download
--
-- Run after: 193_order_tips.sql, together with the app update.

begin;

drop function public.send_order_receipt(uuid);
create function public.send_order_receipt(p_invoice uuid, p_pdf text default null) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  o record;
  v_key text;
  v_rows text;
  v_html text;
  v_attach jsonb := '{}'::jsonb;
begin
  select io.*, i.client_email, i.invoice_number, t.total, t.payment_status, e.name as event_name, p.cash_receipts,
         coalesce(nullif(ph.business_name, ''), ph.display_name, 'Your photographer') as studio, ph.logo_r2_key,
         (select ip.method from invoice_payments ip where ip.invoice_id = i.id order by ip.created_at desc limit 1) as paid_with
    into o
    from invoice_orders io
    join invoices i on i.id = io.invoice_id
    join invoice_totals t on t.invoice_id = i.id
    join order_events e on e.id = io.event_id
    join order_pages p on p.photographer_id = io.photographer_id
    join photographers ph on ph.id = io.photographer_id
   where io.invoice_id = p_invoice and io.photographer_id = auth.uid() and i.status = 'sent'
     for update of io;
  if not found or o.receipt_sent_at is not null or not o.cash_receipts or o.payment_status <> 'paid'
     or o.paid_with is distinct from 'cash' or nullif(btrim(o.client_email), '') is null then
    return false;
  end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then return false; end if;

  select string_agg('<tr><td style="padding:8px 0;color:#111111;font-size:14px;">' || fv_escape_html(
           case when l.quantity <> 1 then trim_scale(l.quantity)::text || ' × ' else '' end || l.title || coalesce(', ' || l.description, '')) ||
           '</td><td style="padding:8px 0;color:#111111;font-size:14px;text-align:right;">$' ||
           to_char(l.quantity * l.unit_price, 'FM999,999,990.00') || '</td></tr>', '' order by l.sort_order)
    into v_rows from invoice_line_items l where l.invoice_id = p_invoice;

  v_html := '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,''Segoe UI'',sans-serif;">' ||
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 20px;"><tr><td align="center">' ||
    '<table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;">' ||
    '<tr><td style="background:#111111;padding:24px 32px;text-align:center;">' ||
    case when o.logo_r2_key is not null
      then '<img src="https://finalvault-worker.sitranephotography.workers.dev/logo/' || fv_escape_html(o.logo_r2_key) || '" alt="' || fv_escape_html(o.studio) || '" height="40" style="display:inline-block;max-width:200px;max-height:40px;object-fit:contain;border:0;" />'
      else '<p style="margin:0;color:#ffffff;font-size:15px;font-weight:600;">' || fv_escape_html(o.studio) || '</p>' end ||
    '</td></tr><tr><td style="padding:28px 32px;">' ||
    '<p style="margin:0 0 4px;color:#111111;font-size:20px;font-weight:700;">Thanks for your order</p>' ||
    '<p style="margin:0 0 20px;color:#6b7280;font-size:13px;">Order ' || o.order_number || ', ' || fv_escape_html(o.event_name) || '</p>' ||
    '<table cellpadding="0" cellspacing="0" width="100%">' || v_rows ||
    '<tr><td style="padding:12px 0 0;border-top:1px solid #e5e7eb;color:#111111;font-size:15px;font-weight:700;">Paid in cash</td>' ||
    '<td style="padding:12px 0 0;border-top:1px solid #e5e7eb;color:#111111;font-size:15px;font-weight:700;text-align:right;">$' || to_char(o.total, 'FM999,999,990.00') || '</td></tr></table>' ||
    '<p style="margin:20px 0 0;color:#6b7280;font-size:12px;">Invoice #' || o.invoice_number || '</p>' ||
    '</td></tr></table></td></tr></table></body></html>';

  -- Base64 of a PDF, about 1.5 MB at most; anything else is left out.
  if p_pdf is not null and length(p_pdf) between 100 and 2000000 and left(p_pdf, 5) = 'JVBER' and p_pdf !~ '[^A-Za-z0-9+/=]' then
    v_attach := jsonb_build_object('attachments', jsonb_build_array(jsonb_build_object(
      'filename', 'Receipt_' || coalesce('Order_' || o.order_number, 'Tip') || '_Invoice_' || o.invoice_number || '.pdf', 'content', p_pdf)));
    v_html := replace(v_html, 'Invoice #' || o.invoice_number || '</p>', 'Invoice #' || o.invoice_number || '. Your receipt is attached as a PDF.</p>');
  end if;

  perform fv_resend_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', regexp_replace(o.studio, '[<>"\r\n]', '', 'g') || ' <noreply@mail.final-vault.app>',
      'to', jsonb_build_array(o.client_email),
      'subject', 'Your receipt from ' || o.studio,
      'html', v_html) || v_attach);
  update invoice_orders set receipt_sent_at = now() where invoice_id = p_invoice;
  return true;
end $$;

revoke all on function public.send_order_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.send_order_receipt(uuid, text) to authenticated;

create or replace function public.get_order(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'slug', p.slug, 'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''), 'logo_key', ph.logo_r2_key, 'logo_dark_key', ph.logo_dark_r2_key,
    'event', e.name, 'invoice_number', i.invoice_number,
    'paid_on', (select max(ip.paid_date) from invoice_payments ip where ip.invoice_id = i.id),
    'paid_with', (select json_agg(distinct ip.method) from invoice_payments ip where ip.invoice_id = i.id),
    'number', o.order_number, 'name', o.customer_name, 'method', o.method,
    'state', case when i.status = 'void' then 'cancelled' when t.payment_status = 'paid' then 'paid' else 'waiting' end,
    'total', t.total, 'balance', t.balance_due,
    'methods', fv_order_methods(o.photographer_id),
    'items', (select json_agg(json_build_object('title', l.title, 'choice', l.description, 'qty', l.quantity, 'price', l.unit_price) order by l.sort_order)
                from invoice_line_items l where l.invoice_id = i.id))
  from invoice_orders o
  join invoices i on i.id = o.invoice_id
  join invoice_totals t on t.invoice_id = i.id
  join order_events e on e.id = o.event_id
  join order_pages p on p.photographer_id = o.photographer_id
  join photographers ph on ph.id = o.photographer_id
  where o.token = p_token
$$;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
--   drop function public.send_order_receipt(uuid, text);
--   Then run send_order_receipt (with its grants) and get_order from 191 again.
