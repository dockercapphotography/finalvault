-- 175_rls_initplan.sql
-- v1.7.3 housekeeping, step 2, from Supabase's performance advisor (Dec 30, 2026).
-- Run after 174. Safe to run twice.
--
-- 98 row-level-security policies call auth.uid() directly, which Postgres re-runs for every row it
-- checks. Written as (select auth.uid()) it runs once per query. Same rule, same rows allowed, just
-- faster on big tables. Each policy keeps its name, its roles and its command; only the text of its
-- USING / WITH CHECK is rewritten, and only the auth.uid() calls change. The statements were
-- generated from the live policies on Dec 30, 2026.
--
-- A policy or table this copy does not have is skipped (so the same file runs on the test copy); if a
-- policy is skipped for any other reason a WARNING names it. Afterwards this should return 0:
--   select count(*) from pg_policies where schemaname = 'public'
--     and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ 'auth\.(uid|jwt|role)\(\)'
--     and not (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* 'select\s+auth\.';
--
-- Rollback: put the plain auth.uid() back in a policy with ALTER POLICY ... USING (...) the old way;
-- nothing else depends on this change.

DO $$
DECLARE
  r record;
  v_sql text;
BEGIN
  PERFORM set_config('search_path', 'public', true);
  FOR r IN
    SELECT * FROM (VALUES
      ($q$storage_tiers$q$, $q$Admins can manage tiers$q$, $q$( SELECT photographers.is_admin
   FROM photographers
  WHERE (photographers.id = (select auth.uid())))$q$, NULL),
      ($q$photographers$q$, $q$Admins can view all photographers$q$, $q$((id = (select auth.uid())) OR is_admin())$q$, NULL),
      ($q$bell_notification_preferences$q$, $q$Photographers can create their own bell preferences$q$, NULL, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$notification_preferences$q$, $q$Photographers can create their own notification preferences$q$, NULL, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$push_notification_preferences$q$, $q$Photographers can create their own push preferences$q$, NULL, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$gallery_favorites$q$, $q$Photographers can delete favorites for their galleries$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$push_subscriptions$q$, $q$Photographers can delete own push subscriptions$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$photographers$q$, $q$Photographers can insert own profile$q$, NULL, $q$((select auth.uid()) = id)$q$),
      ($q$push_subscriptions$q$, $q$Photographers can insert own push subscriptions$q$, NULL, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$galleries$q$, $q$Photographers can manage own galleries$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$gallery_clients$q$, $q$Photographers can manage own gallery_clients$q$, $q$(EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = gallery_clients.gallery_id) AND (g.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = gallery_clients.gallery_id) AND (g.photographer_id = (select auth.uid())))))$q$),
      ($q$gallery_images$q$, $q$Photographers can manage own images$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$gallery_tag_assignments$q$, $q$Photographers can manage own tag assignments$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$),
      ($q$gallery_tags$q$, $q$Photographers can manage own tags$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$email_templates$q$, $q$Photographers can manage own templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$gallery_templates$q$, $q$Photographers can manage own templates$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$gallery_folders$q$, $q$Photographers can manage their own folders$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$notifications$q$, $q$Photographers can mark their own notifications read$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$gallery_comments$q$, $q$Photographers can read comments on their own galleries$q$, $q$(EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = gallery_comments.gallery_id) AND (g.photographer_id = (select auth.uid())))))$q$, NULL),
      ($q$gallery_favorites$q$, $q$Photographers can read favorites for their galleries$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$photographer_domains$q$, $q$Photographers can read own domain$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$zip_jobs$q$, $q$Photographers can read own galleries' zip jobs$q$, $q$(EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = zip_jobs.gallery_id) AND (g.photographer_id = (select auth.uid())))))$q$, NULL),
      ($q$photographers$q$, $q$Photographers can read own profile$q$, $q$((select auth.uid()) = id)$q$, NULL),
      ($q$photographer_storage$q$, $q$Photographers can read own storage$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$gallery_selections$q$, $q$Photographers can read selections for their galleries$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$gallery_viewers$q$, $q$Photographers can read viewers for their own galleries$q$, $q$(EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = gallery_viewers.gallery_id) AND (g.photographer_id = (select auth.uid())))))$q$, NULL),
      ($q$gallery_comments$q$, $q$Photographers can reply on their own galleries$q$, NULL, $q$((photographer_id = (select auth.uid())) AND (viewer_id IS NULL) AND (EXISTS ( SELECT 1
   FROM galleries g
  WHERE ((g.id = gallery_comments.gallery_id) AND (g.photographer_id = (select auth.uid()))))))$q$),
      ($q$gallery_images$q$, $q$Photographers can update own images$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$notification_preferences$q$, $q$Photographers can update own notification preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$photographers$q$, $q$Photographers can update own profile$q$, $q$((select auth.uid()) = id)$q$, NULL),
      ($q$bell_notification_preferences$q$, $q$Photographers can update their own bell preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$notification_preferences$q$, $q$Photographers can update their own notification preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$push_notification_preferences$q$, $q$Photographers can update their own push preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, $q$((select auth.uid()) = photographer_id)$q$),
      ($q$gallery_activity_log$q$, $q$Photographers can view own gallery activity$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$notification_preferences$q$, $q$Photographers can view own notification preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$push_subscriptions$q$, $q$Photographers can view own push subscriptions$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$photographer_storage$q$, $q$Photographers can view own storage$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$bell_notification_preferences$q$, $q$Photographers can view their own bell preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$notification_preferences$q$, $q$Photographers can view their own notification preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$notifications$q$, $q$Photographers can view their own notifications$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$push_notification_preferences$q$, $q$Photographers can view their own push preferences$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$clients$q$, $q$Photographers manage own clients$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$contract_templates$q$, $q$Photographers manage own contract templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$contracts$q$, $q$Photographers manage own contracts$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$email_notification_preferences$q$, $q$Photographers manage own email notification preferences$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$signup_inquiry_windows$q$, $q$Photographers manage own inquiry windows$q$, $q$(signup_page_id IN ( SELECT signup_pages.id
   FROM signup_pages
  WHERE (signup_pages.photographer_id = (select auth.uid()))))$q$, $q$(signup_page_id IN ( SELECT signup_pages.id
   FROM signup_pages
  WHERE (signup_pages.photographer_id = (select auth.uid()))))$q$),
      ($q$invoice_catalog_items$q$, $q$Photographers manage own invoice catalog$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$invoice_email_templates$q$, $q$Photographers manage own invoice email templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$invoice_line_items$q$, $q$Photographers manage own invoice line items$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_line_items.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_line_items.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$),
      ($q$invoice_payments$q$, $q$Photographers manage own invoice payments$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_payments.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_payments.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$),
      ($q$invoice_payment_schedule$q$, $q$Photographers manage own invoice schedules$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_payment_schedule.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM invoices i
  WHERE ((i.id = invoice_payment_schedule.invoice_id) AND (i.photographer_id = (select auth.uid())))))$q$),
      ($q$invoice_template_items$q$, $q$Photographers manage own invoice template items$q$, $q$(EXISTS ( SELECT 1
   FROM invoice_templates t
  WHERE ((t.id = invoice_template_items.template_id) AND (t.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM invoice_templates t
  WHERE ((t.id = invoice_template_items.template_id) AND (t.photographer_id = (select auth.uid())))))$q$),
      ($q$invoice_template_schedule$q$, $q$Photographers manage own invoice template schedules$q$, $q$(EXISTS ( SELECT 1
   FROM invoice_templates t
  WHERE ((t.id = invoice_template_schedule.template_id) AND (t.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM invoice_templates t
  WHERE ((t.id = invoice_template_schedule.template_id) AND (t.photographer_id = (select auth.uid())))))$q$),
      ($q$invoice_templates$q$, $q$Photographers manage own invoice templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$invoices$q$, $q$Photographers manage own invoices$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$pinned_galleries$q$, $q$Photographers manage own pinned galleries$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$pinned_images$q$, $q$Photographers manage own pinned images$q$, $q$((select auth.uid()) = photographer_id)$q$, NULL),
      ($q$pose_folder_items$q$, $q$Photographers manage own pose folder items$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$pose_folders$q$, $q$Photographers manage own pose folders$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$pose_library_images$q$, $q$Photographers manage own pose library$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$review_request_templates$q$, $q$Photographers manage own review request templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$gallery_sets$q$, $q$Photographers manage own sets$q$, $q$(gallery_id IN ( SELECT galleries.id
   FROM galleries
  WHERE (galleries.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$shot_list_email_templates$q$, $q$Photographers manage own shot list email templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$shot_list_items$q$, $q$Photographers manage own shot list items$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$),
      ($q$shot_list_sections$q$, $q$Photographers manage own shot list sections$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$),
      ($q$session_shot_lists$q$, $q$Photographers manage own shot lists$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$),
      ($q$pose_tag_dismissals$q$, $q$Photographers manage own tag dismissals$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$pose_tag_groups$q$, $q$Photographers manage own tag groups$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$pose_tag_vocabulary$q$, $q$Photographers manage own tag vocabulary$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$watermarks$q$, $q$Photographers manage own watermarks$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$signup_shoot_type_questionnaires$q$, $q$Photographers manage their own shoot type questionnaires$q$, $q$(EXISTS ( SELECT 1
   FROM (signup_shoot_types st
     JOIN signup_pages sp ON ((sp.id = st.signup_page_id)))
  WHERE ((st.id = signup_shoot_type_questionnaires.shoot_type_id) AND (sp.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM (signup_shoot_types st
     JOIN signup_pages sp ON ((sp.id = st.signup_page_id)))
  WHERE ((st.id = signup_shoot_type_questionnaires.shoot_type_id) AND (sp.photographer_id = (select auth.uid())))))$q$),
      ($q$signup_shoot_types$q$, $q$Photographers manage their own shoot types$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_shoot_types.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_shoot_types.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$),
      ($q$signup_pages$q$, $q$Photographers manage their own signup pages$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$signup_slots$q$, $q$Photographers manage their own slots$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_slots.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_slots.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$),
      ($q$shot_list_comments$q$, $q$Photographers moderate comments on own lists$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$),
      ($q$shot_list_favorites$q$, $q$Photographers read and remove favorites on own lists$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$shot_list_viewers$q$, $q$Photographers read and remove viewers on own lists$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$shot_list_comments$q$, $q$Photographers read comments on own lists$q$, $q$(shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$ai_usage_log$q$, $q$Photographers read own AI usage$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$conversations$q$, $q$Photographers read own conversations$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$photographer_features$q$, $q$Photographers read own features$q$, $q$((photographer_id = (select auth.uid())) OR is_admin())$q$, NULL),
      ($q$invoice_email_log$q$, $q$Photographers read own invoice email log$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$messages$q$, $q$Photographers read own messages$q$, $q$(conversation_id IN ( SELECT conversations.id
   FROM conversations
  WHERE (conversations.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$shot_list_email_log$q$, $q$Photographers read own shot list email log$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$shot_list_comments$q$, $q$Photographers reply on own lists$q$, NULL, $q$((photographer_id = (select auth.uid())) AND (viewer_id IS NULL) AND (shot_list_id IN ( SELECT session_shot_lists.id
   FROM session_shot_lists
  WHERE (session_shot_lists.photographer_id = (select auth.uid())))))$q$),
      ($q$signup_slots$q$, $q$Photographers update slots on their own signup pages$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_slots.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$, $q$(EXISTS ( SELECT 1
   FROM signup_pages sp
  WHERE ((sp.id = signup_slots.signup_page_id) AND (sp.photographer_id = (select auth.uid())))))$q$),
      ($q$testimonial_requests$q$, $q$Photographers view own testimonial requests$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$testimonial_submissions$q$, $q$Photographers view own testimonial submissions$q$, $q$(photographer_id = (select auth.uid()))$q$, NULL),
      ($q$questionnaire_sends$q$, $q$Photographers view sends for their own sessions$q$, $q$(EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = questionnaire_sends.session_id) AND (s.photographer_id = (select auth.uid())))))$q$, NULL),
      ($q$session_submissions$q$, $q$photographers delete own session submissions$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$questionnaire_questions$q$, $q$photographers manage own questionnaire questions$q$, $q$(template_id IN ( SELECT questionnaire_templates.id
   FROM questionnaire_templates
  WHERE (questionnaire_templates.photographer_id = (select auth.uid()))))$q$, $q$(template_id IN ( SELECT questionnaire_templates.id
   FROM questionnaire_templates
  WHERE (questionnaire_templates.photographer_id = (select auth.uid()))))$q$),
      ($q$questionnaire_templates$q$, $q$photographers manage own questionnaire templates$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$session_galleries$q$, $q$photographers manage own session galleries$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$session_questionnaires$q$, $q$photographers manage own session questionnaires$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$),
      ($q$sessions$q$, $q$photographers manage own sessions$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$),
      ($q$session_submissions$q$, $q$photographers read own session submissions$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$, NULL),
      ($q$session_submissions$q$, $q$photographers update own session submissions$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$, $q$(session_id IN ( SELECT sessions.id
   FROM sessions
  WHERE (sessions.photographer_id = (select auth.uid()))))$q$),
      ($q$microsites$q$, $q$microsites_owner_all$q$, $q$(photographer_id = (select auth.uid()))$q$, $q$(photographer_id = (select auth.uid()))$q$)
    ) AS v(tbl, pol, using_expr, check_expr)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = r.tbl AND p.policyname = r.pol)
    THEN
      v_sql := format('ALTER POLICY %I ON public.%I', r.pol, r.tbl)
            || CASE WHEN r.using_expr IS NOT NULL THEN ' USING (' || r.using_expr || ')' ELSE '' END
            || CASE WHEN r.check_expr IS NOT NULL THEN ' WITH CHECK (' || r.check_expr || ')' ELSE '' END;
      BEGIN
        EXECUTE v_sql;
      EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
        RAISE WARNING '175: skipped policy "%" on % (%)', r.pol, r.tbl, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;
