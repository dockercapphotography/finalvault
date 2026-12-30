-- 173_portal_shot_list_details.sql
-- v1.7.2: the portal's shot list card on the Session page looks like the photographer's:
-- pose names, notes and sections. Run after 172.
--
-- Exactly 172's get_client_portal_data, except each entry in 'shot_lists' gains 'sections'
-- (id, title, in the list's order) and each pose gains title, note, section_id and
-- source ('library' or 'client'), comment_count (every comment on the pose, which the client page shows too), and the
-- poses cap goes from 24 to 48. 172 added, for reference:
--   requires_code  the list needs an access code to open
--   viewer_id      this client's own viewer on the list (their email), or null
--   picked_count   poses this client has marked as favorites
--   comment_count  comments this client has written on the list
--   poses          up to 24 poses (id, image_key, width, height, picked), in the
--                  list's order. Left empty while the list needs a code the client
--                  hasn't used yet (no viewer), so nothing is shown behind the code.
-- Nothing else changes. Images still go through the worker's shot_list check.
--
-- Rollback: run 172_portal_shot_list_board.sql again.

DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(need.t || '.' || need.c, ', ') INTO v_missing
    FROM (VALUES
      ('shot_list_favorites','item_id'), ('shot_list_favorites','viewer_id'),
      ('shot_list_comments','viewer_id'), ('shot_list_comments','shot_list_id'),
      ('shot_list_comments','deleted_at'),
      ('shot_list_items','sort_order'), ('shot_list_items','width'), ('shot_list_items','height'),
      ('shot_list_items','note'), ('shot_list_items','section_id'), ('shot_list_comments','item_id'),
      ('shot_list_sections','title'), ('shot_list_sections','sort_order'), ('shot_list_sections','shot_list_id'),
      ('pose_library_images','title'),
      ('shot_list_viewers','email'), ('shot_list_viewers','last_seen_at'),
      ('session_shot_lists','require_access_code')
    ) AS need(t, c)
   WHERE NOT EXISTS (
     SELECT 1 FROM information_schema.columns ic
      WHERE ic.table_schema = 'public' AND ic.table_name = need.t AND ic.column_name = need.c);
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '173 stopped, nothing changed. Missing column(s): %', v_missing;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_client_portal_data(p_token text, p_password text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_client clients;
  v_result JSON;
  v_now timestamptz := now();
  v_attempts integer;
  v_delay_seconds numeric;
BEGIN
  SELECT * INTO v_client FROM clients WHERE portal_token = p_token;
  IF v_client IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_client.portal_password_hash IS NOT NULL THEN

    IF v_client.portal_password_locked_until IS NOT NULL AND v_client.portal_password_locked_until > v_now THEN
      RETURN json_build_object(
        'password_required', true,
        'locked', true,
        'retry_after_seconds', EXTRACT(EPOCH FROM (v_client.portal_password_locked_until - v_now))
      );
    END IF;

    IF p_password IS NULL THEN
      RETURN json_build_object('password_required', true, 'locked', false);
    END IF;

    IF crypt(p_password, v_client.portal_password_hash) = v_client.portal_password_hash THEN
      UPDATE clients
      SET portal_password_attempts = 0,
          portal_password_locked_until = NULL,
          portal_password_last_attempt_at = NULL
      WHERE id = v_client.id;
    ELSE
      IF v_client.portal_password_last_attempt_at IS NOT NULL
         AND v_now - v_client.portal_password_last_attempt_at > interval '1 hour' THEN
        v_attempts := 1;
      ELSE
        v_attempts := v_client.portal_password_attempts + 1;
      END IF;

      IF v_attempts > 5 THEN
        v_delay_seconds := LEAST(15 * POWER(2, v_attempts - 6), 86400);
        UPDATE clients
        SET portal_password_attempts = v_attempts,
            portal_password_locked_until = v_now + (v_delay_seconds || ' seconds')::interval,
            portal_password_last_attempt_at = v_now
        WHERE id = v_client.id;

        RETURN json_build_object(
          'password_required', true,
          'locked', true,
          'retry_after_seconds', v_delay_seconds,
          'error', 'invalid_password'
        );
      ELSE
        UPDATE clients
        SET portal_password_attempts = v_attempts,
            portal_password_last_attempt_at = v_now
        WHERE id = v_client.id;

        RETURN json_build_object('password_required', true, 'locked', false, 'error', 'invalid_password');
      END IF;
    END IF;

  END IF;

  SELECT json_build_object(
    'password_required', false,
    'client', json_build_object(
      'id', v_client.id,
      'first_name', v_client.first_name,
      'last_name', v_client.last_name,
      'email', v_client.email,
      'photographer_id', v_client.photographer_id
    ),
    'galleries', (
      SELECT COALESCE(json_agg(deduped.* ORDER BY deduped.event_date DESC NULLS LAST), '[]'::json)
      FROM (
        SELECT DISTINCT ON (g.id)
          g.id, g.title, g.event_name, g.event_date, g.share_token,
          g.cover_r2_key, g.cover_focus_x, g.cover_focus_y,
          g.is_active, g.expires_at, g.session_id, g.session_name,
          g.require_password, g.plain_password,
          g.require_download_pin, g.plain_download_pin,
          EXISTS (
            SELECT 1 FROM gallery_viewers gv
            WHERE gv.gallery_id = g.id
              AND v_client.email IS NOT NULL
              AND lower(trim(gv.email)) = lower(trim(v_client.email))
          ) AS viewed
        FROM (
          SELECT g.id, g.title, g.event_name, g.event_date, g.share_token,
                 g.cover_r2_key, g.cover_focus_x, g.cover_focus_y,
                 g.is_active, g.expires_at,
                 NULL::UUID AS session_id, NULL::TEXT AS session_name,
                 g.require_password, g.plain_password,
                 g.require_download_pin, g.plain_download_pin
          FROM galleries g
          JOIN gallery_clients gc ON gc.gallery_id = g.id
          WHERE gc.client_id = v_client.id
          UNION ALL
          SELECT g.id, g.title, g.event_name, g.event_date, g.share_token,
                 g.cover_r2_key, g.cover_focus_x, g.cover_focus_y,
                 g.is_active, g.expires_at,
                 s.id AS session_id, s.name AS session_name,
                 g.require_password, g.plain_password,
                 g.require_download_pin, g.plain_download_pin
          FROM galleries g
          JOIN session_galleries sg ON sg.gallery_id = g.id
          JOIN sessions s ON s.id = sg.session_id
          WHERE s.client_id = v_client.id
        ) g
        ORDER BY g.id, g.session_id NULLS LAST
      ) deduped
    ),
    'contracts', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', c.id, 'title', c.title, 'status', c.status,
        'sign_token', c.sign_token, 'sent_at', c.sent_at,
        'signed_at', c.signed_at, 'signed_name', c.signed_name,
        'photographer_signed_at', c.photographer_signed_at,
        'photographer_signed_name', c.photographer_signed_name,
        'body_hash', c.body_hash, 'pdf_r2_key', c.pdf_r2_key,
        -- v1.7.2 (169): which session the agreement belongs to (null = none)
        'session_id', c.session_id
      ) ORDER BY COALESCE(c.signed_at, c.sent_at) DESC), '[]'::json)
      FROM contracts c
      WHERE c.client_id = v_client.id AND c.status IN ('sent', 'pending_photographer', 'signed')
    ),
    'pending_questionnaires', (
      SELECT COALESCE(json_agg(json_build_object(
        'session_id', s.id,
        'session_name', s.name,
        'submit_token', s.submit_token,
        'questionnaire_id', sq.questionnaire_id,
        'questionnaire_name', qt.name
      )), '[]'::json)
      FROM sessions s
      JOIN session_questionnaires sq ON sq.session_id = s.id
      JOIN questionnaire_templates qt ON qt.id = sq.questionnaire_id
      WHERE s.client_id = v_client.id
        AND s.submit_token IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM session_submissions ss
          WHERE ss.session_id = s.id
            AND ss.questionnaire_id = sq.questionnaire_id
            AND v_client.email IS NOT NULL
            AND lower(trim(ss.email)) = lower(trim(v_client.email))
        )
    ),
    -- v1.6.0 (115): sent invoices only; drafts and voids stay private.
    -- Everything the portal list and detail pages need, so the detail page
    -- reads the same cached payload. Payment notes are photographer-only
    -- and are not included.
    'invoices', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', i.id,
        'invoice_number', i.invoice_number,
        'session_id', i.session_id,
        'session_name', s.name,
        'session_date', s.session_date,
        'notes', i.notes,
        'due_date', i.due_date,
        'sent_at', i.sent_at,
        'created_at', i.created_at,
        'tax_rate', i.tax_rate,
        'discount_rate', i.discount_rate,
        'subtotal', t.subtotal,
        'discount_amount', t.discount_amount,
        'tax_amount', t.tax_amount,
        'total', t.total,
        'amount_paid', t.amount_paid,
        'balance_due', t.balance_due,
        'payment_status', t.payment_status,
        'next_due_date', t.next_due_date,
        'is_overdue', t.is_overdue,
        -- What the Pay button asks for: the rest of the next unpaid
        -- installment, or the whole balance when there's no schedule.
        'next_amount', COALESCE((
          SELECT ss.amount - ss.allocated
          FROM invoice_schedule_status ss
          WHERE ss.invoice_id = i.id AND ss.row_status <> 'paid'
          ORDER BY ss.sequence LIMIT 1
        ), t.balance_due),
        'pay_platform', pay.platform,
        'pay_value', pay.value,
        'line_items', (
          SELECT COALESCE(json_agg(json_build_object(
            'title', li.title, 'description', li.description,
            'quantity', li.quantity, 'unit_price', li.unit_price, 'unit_label', li.unit_label,
            'taxable', li.taxable, 'line_total', round(li.quantity * li.unit_price, 2)
          ) ORDER BY li.sort_order, li.created_at), '[]'::json)
          FROM invoice_line_items li WHERE li.invoice_id = i.id
        ),
        'schedule', (
          SELECT COALESCE(json_agg(json_build_object(
            'sequence', ss.sequence, 'amount', ss.amount, 'due_date', ss.due_date,
            'allocated', ss.allocated, 'row_status', ss.row_status
          ) ORDER BY ss.sequence), '[]'::json)
          FROM invoice_schedule_status ss WHERE ss.invoice_id = i.id
        ),
        'payments', (
          SELECT COALESCE(json_agg(json_build_object(
            'amount', p.amount, 'paid_date', p.paid_date, 'method', p.method
          ) ORDER BY p.paid_date, p.created_at), '[]'::json)
          FROM invoice_payments p WHERE p.invoice_id = i.id
        )
      ) ORDER BY i.sent_at DESC NULLS LAST, i.invoice_number DESC), '[]'::json)
      FROM invoices i
      JOIN invoice_totals t ON t.invoice_id = i.id
      LEFT JOIN sessions s ON s.id = i.session_id
      LEFT JOIN photographers ph ON ph.id = i.photographer_id
      LEFT JOIN LATERAL (
        SELECT x.platform, NULLIF(btrim(ph.payment_links ->> x.platform), '') AS value
        FROM (SELECT COALESCE(i.payment_platform, ph.default_invoice_platform) AS platform) x
      ) pay ON true
      WHERE i.client_id = v_client.id
        AND i.photographer_id = v_client.photographer_id
        AND i.status = 'sent'
    ),
    -- v1.7.0 (143): shot lists for this client's sessions, link on only.
    -- joined: someone with the client's email has joined the list (the
    -- portal's dot shows while any list isn't joined yet). The access code
    -- is included like a gallery's password; the portal is the client's.
    'shot_lists', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', l.id,
        'session_id', s.id,
        'session_name', s.name,
        'session_date', s.session_date,
        'share_token', l.share_token,
        'intro_note', l.intro_note,
        'is_locked', l.is_locked,
        -- v1.7.1 (155): a list that holds locked poses keeps its code private;
        -- the photographer sends it themselves (needs their pose PIN).
        'access_code', CASE WHEN l.require_access_code AND NOT public.fv_list_has_locked_poses(l.id) THEN l.access_code END,
        'code_withheld', l.require_access_code AND public.fv_list_has_locked_poses(l.id),
        'pose_count', (SELECT count(*) FROM shot_list_items it
                        WHERE it.shot_list_id = l.id AND (it.source = 'library' OR it.status = 'approved')),
        'joined', me.id IS NOT NULL,
        -- v1.7.2 (172): what the Shot lists page shows on each card.
        'requires_code', l.require_access_code,
        'viewer_id', me.id,
        'picked_count', CASE WHEN me.id IS NULL THEN 0 ELSE
          (SELECT count(*) FROM shot_list_favorites f
             JOIN shot_list_items it ON it.id = f.item_id
            WHERE f.viewer_id = me.id AND it.shot_list_id = l.id
              AND (it.source = 'library' OR it.status = 'approved')) END,
        'comment_count', CASE WHEN me.id IS NULL THEN 0 ELSE
          (SELECT count(*) FROM shot_list_comments c
            WHERE c.shot_list_id = l.id AND c.viewer_id = me.id AND c.deleted_at IS NULL) END,
        'sections', CASE WHEN l.require_access_code AND me.id IS NULL THEN '[]'::json ELSE
          (SELECT COALESCE(json_agg(json_build_object('id', sc.id, 'title', sc.title)
                                    ORDER BY sc.sort_order, sc.created_at), '[]'::json)
             FROM shot_list_sections sc WHERE sc.shot_list_id = l.id) END,
        'poses', CASE WHEN l.require_access_code AND me.id IS NULL THEN '[]'::json ELSE
          (SELECT COALESCE(json_agg(json_build_object(
              'id', q.id, 'image_key', q.image_key, 'width', q.width, 'height', q.height, 'picked', q.picked,
              'source', q.source, 'title', q.title, 'note', q.note, 'section_id', q.section_id, 'comment_count', q.comment_count
            ) ORDER BY q.sort_order, q.created_at), '[]'::json)
             FROM (
               SELECT it.id, it.source, it.sort_order, it.created_at,
                      COALESCE(it.r2_key, p.r2_key) AS image_key,
                      COALESCE(it.width, p.width) AS width,
                      COALESCE(it.height, p.height) AS height,
                      p.title AS title, it.note, it.section_id,
                      (SELECT count(*) FROM shot_list_comments c
                        WHERE c.item_id = it.id AND c.deleted_at IS NULL) AS comment_count,
                      EXISTS (SELECT 1 FROM shot_list_favorites f
                               WHERE f.item_id = it.id AND f.viewer_id = me.id) AS picked
                 FROM shot_list_items it
                 LEFT JOIN pose_library_images p ON p.id = it.library_image_id
                WHERE it.shot_list_id = l.id AND (it.source = 'library' OR it.status = 'approved')
                ORDER BY it.sort_order, it.created_at
                LIMIT 48
             ) q) END
      ) ORDER BY s.session_date DESC NULLS FIRST, l.created_at DESC), '[]'::json)
      FROM session_shot_lists l
      JOIN sessions s ON s.id = l.session_id
      LEFT JOIN LATERAL (
        SELECT v.id FROM shot_list_viewers v
         WHERE v.shot_list_id = l.id
           AND v_client.email IS NOT NULL
           AND lower(btrim(v.email)) = lower(btrim(v_client.email))
         ORDER BY v.last_seen_at DESC NULLS LAST
         LIMIT 1
      ) me ON true
      WHERE s.client_id = v_client.id
        AND s.photographer_id = v_client.photographer_id
        AND l.is_active
    ),
    -- v1.7.2 (169, 170): the client's sessions, for the portal's Home, Sessions and
    -- session pages. Inquiries are included (status 'inquiry'); the portal shows
    -- them as Pending until the photographer books them.
    -- Everything else about a session (gallery, paperwork, shot list, chat)
    -- is matched to it by session_id from the other lists.
    'sessions', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', s.id,
        'name', s.name,
        'status', s.status,
        'session_date', s.session_date,
        'start_time', s.start_time,
        'end_time', s.end_time,
        'location', s.location,
        'chat_enabled', s.chat_enabled
      ) ORDER BY s.session_date DESC NULLS FIRST, s.created_at DESC), '[]'::json)
      FROM sessions s
      WHERE s.client_id = v_client.id
        AND s.photographer_id = v_client.photographer_id
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$
