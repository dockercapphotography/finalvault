-- 189: notify_gallery_activity_push() is a trigger function and nothing
-- should be able to call it directly (v1.7.3).
--
-- sql/135 took execute away from every trigger function that existed then.
-- sql/181 re-created this one, and a function created from scratch starts
-- with execute for everyone. Live it already had the lock from 135, so this
-- changes nothing there; on a database built from these files it closes the
-- gap that test 304 found. The trigger itself keeps firing: Postgres checks
-- execute rights on a trigger function only when the trigger is created.
-- Safe to run more than once.

begin;

revoke all on function public.notify_gallery_activity_push() from public, anon, authenticated;

commit;
