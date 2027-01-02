#!/bin/bash
# FinalVault database behaviour tests (v1.6.0 invoicing, v1.7.0 shot lists).
#
# Builds throwaway databases on a LOCAL Postgres (16+), applies a stub of the
# live Supabase schema plus migrations 107 onward, then runs the checks
# in this folder. Each check prints "ok ..."; the first failure stops that
# file with "FAIL ...". Never point this at the live database.
#
# Usage, from the repo root:
#   test/sql/run.sh
# Connection comes from the usual PG* variables (PGHOST, PGPORT, PGUSER);
# the user needs CREATEDB and CREATEROLE.

set -u
cd "$(dirname "$0")/../.."
STUB=test/sql/000_stub_live_schema.sql
failures=0

# fresh_db NAME [migration-to-skip]
fresh_db() {
  local db=$1 skip=${2:-}
  dropdb --if-exists "$db" >/dev/null 2>&1
  createdb "$db" || exit 1
  for f in "$STUB" sql/1*.sql sql/2*.sql; do
    # Only the invoicing migrations (107 on) are covered by the stub.
    local n; n=$(basename "$f"); n=${n:0:3}
    if [ "$f" != "$STUB" ] && [ "$((10#$n))" -lt 107 ]; then continue; fi
    # Needs the contracts table, which the tests that want it make themselves.
    if [ "$n" = 202 ]; then continue; fi
    if [ -n "$skip" ] && [[ "$f" == *"$skip"* ]]; then continue; fi
    psql -d "$db" -v ON_ERROR_STOP=1 -q -o /dev/null -f "$f" || { echo "FAILED applying $f"; exit 1; }
  done
}

# run_check DB FILE
run_check() {
  echo "── $2"
  if ! psql -d "$1" -v ON_ERROR_STOP=1 -q -f "test/sql/$2" 2>&1; then failures=$((failures + 1)); fi
}

fresh_db fvtest_a && run_check fvtest_a 200_invoice_tests.sql
fresh_db fvtest_b && run_check fvtest_b 210_save_invoice_tests.sql
fresh_db fvtest_c && run_check fvtest_c 220_invoice_template_tests.sql && run_check fvtest_c 230_mobile_nav_tests.sql
# The money migration test runs 114 itself, on data made before it.
fresh_db fvtest_d 114_ && run_check fvtest_d 240_session_money_migration_tests.sql
fresh_db fvtest_e && run_check fvtest_e 250_portal_invoice_tests.sql
fresh_db fvtest_f && run_check fvtest_f 260_invoice_email_tests.sql
fresh_db fvtest_g && run_check fvtest_g 270_booking_invoice_tests.sql
fresh_db fvtest_j && run_check fvtest_j 275_admin_flag_tests.sql
fresh_db fvtest_h && run_check fvtest_h 280_pose_library_tests.sql
fresh_db fvtest_i && run_check fvtest_i 290_shot_list_tests.sql
fresh_db fvtest_k && run_check fvtest_k 295_pose_folder_tests.sql
fresh_db fvtest_l && run_check fvtest_l 297_ai_premium_tests.sql
fresh_db fvtest_m && run_check fvtest_m 298_pose_tag_list_tests.sql
fresh_db fvtest_n && run_check fvtest_n 299_pose_name_tests.sql
fresh_db fvtest_o && run_check fvtest_o 300_pose_description_tests.sql
fresh_db fvtest_p && run_check fvtest_p 301_admin_ai_usage_tests.sql
fresh_db fvtest_q && run_check fvtest_q 302_shot_list_branding_tests.sql
fresh_db fvtest_r && run_check fvtest_r 303_shot_list_avatar_tests.sql
fresh_db fvtest_s && run_check fvtest_s 304_security_lockdown_tests.sql
fresh_db fvtest_t && run_check fvtest_t 305_shot_list_access_code_tests.sql
fresh_db fvtest_u && run_check fvtest_u 306_shot_list_email_tests.sql
fresh_db fvtest_v && run_check fvtest_v 307_shot_list_notification_tests.sql
fresh_db fvtest_w && run_check fvtest_w 308_shot_list_reply_email_tests.sql
fresh_db fvtest_x && run_check fvtest_x 309_portal_shot_list_tests.sql
# 144 runs inside its test, after data made before it and a wrong-type check.
fresh_db fvtest_y 144_ && run_check fvtest_y 310_deleted_image_cleanup_tests.sql
fresh_db fvtest_z && run_check fvtest_z 311_download_blocking_tests.sql
fresh_db fvtest_za && run_check fvtest_za 312_gallery_no_watermark_tests.sql
fresh_db fvtest_zb && run_check fvtest_zb 313_replaced_photo_links_tests.sql
fresh_db fvtest_zc && run_check fvtest_zc 314_new_tag_groups_tests.sql
fresh_db fvtest_zd && run_check fvtest_zd 315_tag_tidy_tests.sql
fresh_db fvtest_ze && run_check fvtest_ze 316_pose_folder_covers_tests.sql
fresh_db fvtest_zf && run_check fvtest_zf 317_pose_locked_folders_tests.sql
fresh_db fvtest_zg && run_check fvtest_zg 318_shot_list_locked_poses_tests.sql
fresh_db fvtest_zh && run_check fvtest_zh 319_no_test_emails_tests.sql
fresh_db fvtest_zi && run_check fvtest_zi 320_messages_core_tests.sql
fresh_db fvtest_zj && run_check fvtest_zj 321_messages_unhide_tests.sql
fresh_db fvtest_zk && run_check fvtest_zk 322_messages_unread_counts_tests.sql
fresh_db fvtest_zl && run_check fvtest_zl 323_messages_realtime_tests.sql
fresh_db fvtest_zm && run_check fvtest_zm 324_messages_notifications_tests.sql
fresh_db fvtest_zn && run_check fvtest_zn 325_messages_shot_list_threads_tests.sql
fresh_db fvtest_zo && run_check fvtest_zo 326_storage_check_tests.sql
fresh_db fvtest_zp && run_check fvtest_zp 327_admin_accounts_tests.sql
fresh_db fvtest_zq && run_check fvtest_zq 328_profile_dark_logo_tests.sql
fresh_db fvtest_zr && run_check fvtest_zr 329_portal_sessions_tests.sql
fresh_db fvtest_zs && run_check fvtest_zs 330_portal_conversations_sender_tests.sql
fresh_db fvtest_zt && run_check fvtest_zt 331_portal_shot_list_board_tests.sql
fresh_db fvtest_zu && run_check fvtest_zu 332_portal_shot_list_details_tests.sql
fresh_db fvtest_zv && run_check fvtest_zv 333_housekeeping_indexes_tests.sql
fresh_db fvtest_zw && run_check fvtest_zw 334_rls_initplan_tests.sql
fresh_db fvtest_zx && run_check fvtest_zx 335_reply_email_delay_tests.sql
fresh_db fvtest_zy && run_check fvtest_zy 336_admin_set_admin_tests.sql
fresh_db fvtest_zz && run_check fvtest_zz 337_locked_galleries_tests.sql
fresh_db fvtest_zza && run_check fvtest_zza 338_locked_galleries_followup_tests.sql
fresh_db fvtest_zzb && run_check fvtest_zzb 339_gallery_comment_threads_tests.sql
fresh_db fvtest_zzc && run_check fvtest_zzc 340_gallery_comment_push_tests.sql
fresh_db fvtest_zzd && run_check fvtest_zzd 341_portal_general_messages_tests.sql
fresh_db fvtest_zze && run_check fvtest_zze 342_photographer_start_general_tests.sql
fresh_db fvtest_zzf && run_check fvtest_zzf 343_portal_submitted_questionnaires_tests.sql
fresh_db fvtest_zzg && run_check fvtest_zzg 344_template_no_watermark_tests.sql
fresh_db fvtest_zzh && run_check fvtest_zzh 345_purge_unconfirmed_signups_tests.sql
fresh_db fvtest_zzi && run_check fvtest_zzi 346_trigger_function_not_callable_tests.sql
fresh_db fvtest_zzj && run_check fvtest_zzj 347_tools_tests.sql
fresh_db fvtest_zzk && run_check fvtest_zzk 348_order_page_tests.sql
fresh_db fvtest_zzl && run_check fvtest_zzl 349_questionnaire_under_18_tests.sql
fresh_db fvtest_zzm && run_check fvtest_zzm 350_booth_picks_tests.sql
fresh_db fvtest_zzn && run_check fvtest_zzn 351_photo_delivery_tests.sql
fresh_db fvtest_zzo && run_check fvtest_zzo 352_client_list_tests.sql
fresh_db fvtest_zzp && run_check fvtest_zzp 353_client_socials_tests.sql

for db in fvtest_a fvtest_b fvtest_c fvtest_d fvtest_e fvtest_f fvtest_g fvtest_h fvtest_i fvtest_j fvtest_k fvtest_l fvtest_m fvtest_n fvtest_o fvtest_p fvtest_q fvtest_r fvtest_s fvtest_t fvtest_u fvtest_v fvtest_w fvtest_x fvtest_y fvtest_z fvtest_za fvtest_zb fvtest_zc fvtest_zd fvtest_ze fvtest_zf fvtest_zg fvtest_zh fvtest_zi fvtest_zj fvtest_zk fvtest_zl fvtest_zm fvtest_zn fvtest_zo fvtest_zp fvtest_zq fvtest_zr fvtest_zs fvtest_zt fvtest_zu fvtest_zv fvtest_zw fvtest_zx fvtest_zy fvtest_zz fvtest_zza fvtest_zzb fvtest_zzc fvtest_zzd fvtest_zze fvtest_zzf fvtest_zzg fvtest_zzh fvtest_zzi fvtest_zzj fvtest_zzk fvtest_zzl fvtest_zzm fvtest_zzn fvtest_zzo fvtest_zzp; do dropdb --if-exists "$db" >/dev/null 2>&1; done

if [ "$failures" -gt 0 ]; then echo "$failures test file(s) failed"; exit 1; fi
echo "All database checks passed"
