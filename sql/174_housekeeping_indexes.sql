-- 174_housekeeping_indexes.sql
-- v1.7.3 housekeeping, from Supabase's performance and security advisors (Dec 30, 2026).
-- Run after 173. Safe to run twice.
--
--   1. Indexes on 64 foreign keys that had none. Deleting a gallery, session or client has to
--      look up every row that points at it, and the Galleries list counts images per gallery;
--      without these indexes both read whole tables. Two are built for a query, not just the key:
--        galleries (photographer_id, created_at desc)       the Galleries list
--        gallery_activity_log (gallery_id, occurred_at)     the recent-activity feed
--   2. search_path pinned on four email helper functions (advisor: "role mutable search_path").
--   3. Drops microsites_photographer_id_idx, a copy of the unique index microsites_photographer_id_key.
--   4. Adds an id primary key to gallery_access_failures and shot_list_access_failures
--      (append-only logs the advisor flagged for having no primary key). Their code names its columns,
--      so nothing else changes.
--
-- Each step skips a table or column that is not there, so it is the same file on the live
-- database and on the test copy. Plain CREATE INDEX (not CONCURRENTLY) because the SQL editor
-- runs it in one transaction; the tables are small and each build takes a moment.
--
-- Rollback: drop the indexes by name; they only speed things up.
--   drop index if exists public.<name>;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('ai_usage_log_image_id_idx', 'ai_usage_log', 'image_id', 'image_id'),
      ('contracts_template_id_idx', 'contracts', 'template_id', 'template_id'),
      ('conversations_client_id_idx', 'conversations', 'client_id', 'client_id'),
      ('email_templates_photographer_id_idx', 'email_templates', 'photographer_id', 'photographer_id'),
      ('galleries_cover_image_id_idx', 'galleries', 'cover_image_id', 'cover_image_id'),
      ('galleries_photographer_created_idx', 'galleries', 'photographer_id, created_at', 'photographer_id, created_at desc'),
      ('galleries_watermark_id_idx', 'galleries', 'watermark_id', 'watermark_id'),
      ('gallery_activity_log_gallery_occurred_idx', 'gallery_activity_log', 'gallery_id, occurred_at', 'gallery_id, occurred_at'),
      ('gallery_activity_log_image_id_idx', 'gallery_activity_log', 'image_id', 'image_id'),
      ('gallery_activity_log_viewer_id_idx', 'gallery_activity_log', 'viewer_id', 'viewer_id'),
      ('gallery_comments_gallery_id_idx', 'gallery_comments', 'gallery_id', 'gallery_id'),
      ('gallery_comments_image_id_idx', 'gallery_comments', 'image_id', 'image_id'),
      ('gallery_comments_photographer_id_idx', 'gallery_comments', 'photographer_id', 'photographer_id'),
      ('gallery_comments_viewer_id_idx', 'gallery_comments', 'viewer_id', 'viewer_id'),
      ('gallery_favorites_gallery_id_idx', 'gallery_favorites', 'gallery_id', 'gallery_id'),
      ('gallery_favorites_viewer_id_idx', 'gallery_favorites', 'viewer_id', 'viewer_id'),
      ('gallery_images_gallery_id_idx', 'gallery_images', 'gallery_id', 'gallery_id'),
      ('gallery_images_photographer_id_idx', 'gallery_images', 'photographer_id', 'photographer_id'),
      ('gallery_images_watermark_id_idx', 'gallery_images', 'watermark_id', 'watermark_id'),
      ('gallery_selections_viewer_id_idx', 'gallery_selections', 'viewer_id', 'viewer_id'),
      ('gallery_templates_photographer_id_idx', 'gallery_templates', 'photographer_id', 'photographer_id'),
      ('gallery_templates_watermark_id_idx', 'gallery_templates', 'watermark_id', 'watermark_id'),
      ('gallery_viewers_gallery_id_idx', 'gallery_viewers', 'gallery_id', 'gallery_id'),
      ('invoice_email_log_photographer_id_idx', 'invoice_email_log', 'photographer_id', 'photographer_id'),
      ('microsites_booking_signup_page_id_idx', 'microsites', 'booking_signup_page_id', 'booking_signup_page_id'),
      ('microsites_gallery_source_gallery_id_idx', 'microsites', 'gallery_source_gallery_id', 'gallery_source_gallery_id'),
      ('photographer_storage_tier_id_idx', 'photographer_storage', 'tier_id', 'tier_id'),
      ('photographers_active_watermark_id_idx', 'photographers', 'active_watermark_id', 'active_watermark_id'),
      ('pinned_galleries_gallery_id_idx', 'pinned_galleries', 'gallery_id', 'gallery_id'),
      ('pinned_images_image_id_idx', 'pinned_images', 'image_id', 'image_id'),
      ('pose_folders_cover_pose_id_photographer_id_idx', 'pose_folders', 'cover_pose_id, photographer_id', 'cover_pose_id, photographer_id'),
      ('questionnaire_questions_template_id_idx', 'questionnaire_questions', 'template_id', 'template_id'),
      ('questionnaire_sends_questionnaire_id_idx', 'questionnaire_sends', 'questionnaire_id', 'questionnaire_id'),
      ('questionnaire_templates_photographer_id_idx', 'questionnaire_templates', 'photographer_id', 'photographer_id'),
      ('session_galleries_gallery_id_idx', 'session_galleries', 'gallery_id', 'gallery_id'),
      ('session_questionnaires_questionnaire_id_idx', 'session_questionnaires', 'questionnaire_id', 'questionnaire_id'),
      ('session_shot_lists_photographer_id_idx', 'session_shot_lists', 'photographer_id', 'photographer_id'),
      ('session_submissions_client_id_idx', 'session_submissions', 'client_id', 'client_id'),
      ('session_submissions_questionnaire_id_idx', 'session_submissions', 'questionnaire_id', 'questionnaire_id'),
      ('session_submissions_session_id_idx', 'session_submissions', 'session_id', 'session_id'),
      ('sessions_client_id_idx', 'sessions', 'client_id', 'client_id'),
      ('sessions_gallery_id_idx', 'sessions', 'gallery_id', 'gallery_id'),
      ('sessions_photographer_id_idx', 'sessions', 'photographer_id', 'photographer_id'),
      ('sessions_questionnaire_id_idx', 'sessions', 'questionnaire_id', 'questionnaire_id'),
      ('shot_list_activity_notification_id_idx', 'shot_list_activity', 'notification_id', 'notification_id'),
      ('shot_list_activity_photographer_id_idx', 'shot_list_activity', 'photographer_id', 'photographer_id'),
      ('shot_list_activity_viewer_id_idx', 'shot_list_activity', 'viewer_id', 'viewer_id'),
      ('shot_list_comments_item_id_idx', 'shot_list_comments', 'item_id', 'item_id'),
      ('shot_list_comments_photographer_id_idx', 'shot_list_comments', 'photographer_id', 'photographer_id'),
      ('shot_list_comments_viewer_id_idx', 'shot_list_comments', 'viewer_id', 'viewer_id'),
      ('shot_list_email_log_photographer_id_idx', 'shot_list_email_log', 'photographer_id', 'photographer_id'),
      ('shot_list_favorites_viewer_id_idx', 'shot_list_favorites', 'viewer_id', 'viewer_id'),
      ('shot_list_items_library_image_id_idx', 'shot_list_items', 'library_image_id', 'library_image_id'),
      ('shot_list_items_section_id_shot_list_id_idx', 'shot_list_items', 'section_id, shot_list_id', 'section_id, shot_list_id'),
      ('shot_list_items_uploaded_by_viewer_id_shot_list_id_idx', 'shot_list_items', 'uploaded_by_viewer_id, shot_list_id', 'uploaded_by_viewer_id, shot_list_id'),
      ('signup_shoot_type_questionnaires_questionnaire_id_idx', 'signup_shoot_type_questionnaires', 'questionnaire_id', 'questionnaire_id'),
      ('signup_shoot_types_invoice_template_id_idx', 'signup_shoot_types', 'invoice_template_id', 'invoice_template_id'),
      ('signup_shoot_types_signup_page_id_idx', 'signup_shoot_types', 'signup_page_id', 'signup_page_id'),
      ('signup_slots_session_id_idx', 'signup_slots', 'session_id', 'session_id'),
      ('testimonial_submissions_gallery_image_id_idx', 'testimonial_submissions', 'gallery_image_id', 'gallery_image_id'),
      ('watermarks_photographer_id_idx', 'watermarks', 'photographer_id', 'photographer_id'),
      ('zip_jobs_dedup_source_job_id_idx', 'zip_jobs', 'dedup_source_job_id', 'dedup_source_job_id'),
      ('zip_jobs_requested_by_photographer_id_idx', 'zip_jobs', 'requested_by_photographer_id', 'requested_by_photographer_id'),
      ('zip_jobs_requested_by_viewer_id_idx', 'zip_jobs', 'requested_by_viewer_id', 'requested_by_viewer_id')
    ) AS v(idx, tbl, cols, expr)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM unnest(string_to_array(r.cols, ', ')) AS c(col)
          WHERE NOT EXISTS (
            SELECT 1 FROM information_schema.columns k
             WHERE k.table_schema = 'public' AND k.table_name = r.tbl AND k.column_name = c.col))
    THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', r.idx, r.tbl, r.expr);
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('public.build_email_icon_row(jsonb, jsonb)'),
      ('public.fv_escape_html(text)'),
      ('public.fv_keep_lock_flag()'),
      ('public.fv_simple_markdown_html(text)')
    ) AS v(sig)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regclass('public.microsites_photographer_id_key') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.microsites_photographer_id_idx;
  END IF;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gallery_access_failures', 'shot_list_access_failures'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM pg_constraint
                        WHERE conrelid = to_regclass('public.' || t) AND contype = 'p')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = t AND column_name = 'id')
    THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY', t);
    END IF;
  END LOOP;
END $$;
