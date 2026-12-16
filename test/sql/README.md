# Database behaviour tests

These checks cover the invoicing rules that live in the database (migrations 107 onward). They test totals and rounding, the rule that a schedule must add up to the total, locking after a payment, numbering, templates, the session-money migration (114), portal invoice data, email logging and booking invoices. They also test who can read and change what: app users, anonymous visitors and the service role.

From v1.7.0 they also cover the admin-flag fix (125: a photographer can't make themselves an admin) and the Pose Library and Shot Lists (migrations 122–124): the tag vocabulary and its seed, renaming and deleting tags, admin-only feature flags, the AI daily cap, the storage counter, shot list ownership, the public viewer functions (favorites, comments, locks), client uploads recorded by the r2-worker, and the preview check. Migration 126 adds Pose Library folders: one pose in several folders, names unique per photographer, folders that can only hold their own photographer's poses, bulk add and remove, and deletes that never remove poses. Migration 128 makes AI tag suggestions need both a premium plan and the admin switch. Migration 129 adds tags typed on a pose to the tag list (in "Other") and lets a tag group be deleted, moving its tags or removing them from every pose. Migration 130 adds suggested_title, the AI's name suggestion for a pose, and 131 suggested_description, its description suggestion. Migration 132 adds admin_ai_usage(), the admin-only AI usage summary. Migration 133 adds the photographer's branding (microsite look, or studio name and logo) to the client shot list page's data. Migration 134 adds profile photos: the photographer's, and the session's own client's photo only for a visitor whose email matches that client (never another client's), plus the matching preview check. Migration 135 is the Dec 14 security lockdown: folder functions only for their owner, a limit on wrong gallery password and PIN guesses, questionnaire submissions only through the form's token, no table privileges for signed-out visitors beyond the public pages' few columns, no TRUNCATE / TRIGGER / REFERENCES for signed-in users, internal and trigger functions closed, and closed defaults for anything new; 136 removes the old submission policy. Migration 137 makes read-only tables and views read-only for signed-in users, as their migrations intended.

They run on a **local** Postgres, never on Supabase. `000_stub_live_schema.sql` stands in for the parts of the live schema that the migrations touch. The script builds throwaway databases, applies the stub and migrations 107 onward, runs each file, and drops the databases again.

```
test/sql/run.sh
```

Run it from the repo root. You need Postgres 16+ with its contrib extensions (for `pgcrypto`), and a user that can create databases and roles. Connection details come from the usual `PGHOST` / `PGPORT` / `PGUSER` variables.

Each check prints `ok …`. A failing check prints `FAIL …` and stops that file, and the script exits non-zero.

When a new migration changes a live table the stub doesn't have yet, add that table's columns to the stub. Copy them from the live schema; don't guess.
