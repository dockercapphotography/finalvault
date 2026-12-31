# Changelog

All notable changes to FinalVault are documented here.

---

## v1.7.3 — December 30, 2026

### New Features

**Messages**
- Gallery comments are now a conversation: clients get a Comments tab in the gallery and a chat-style sheet on each photo, and you see the same conversations in Messages (a photo list with the chat beside it) and in Activity > Comments (one card per photo with the thread and a reply box)
- Clients can message you from the Client Portal without an active session: every client with Messages on has a General conversation, created on their first message and labelled General in the inbox
- Client page: a per-client Messages switch (off hides General and refuses new messages, history stays), a Messages card showing the General chat, and Start conversation so you can write first
- The reply email delay is a setting (the default stays 10 minutes)
- Gallery comment push notifications are batched after 5 quiet minutes instead of one per comment; comments on deleted photos are hidden (kept in the database)
- Studio replies show your Display name, then Studio name, then "Your photographer", in galleries and the portal

**Galleries**
- Locked galleries: a "Lock with PIN" switch on the Access tab, with the same 6-digit account PIN, unlock timer and Forgot PIN email as the Pose Library. A locked gallery is hidden everywhere (photos, settings, passwords, activity) and shows as a locked card on the home page; deleting a folder needs the unlock, and a gallery that feeds your public website cannot be locked. Clients with the link and code are unaffected
- Gallery templates have their own "No watermark" choice (My default watermark, No watermark, or one of your watermarks), and a new gallery copies it

**Contracts and questionnaires**
- Download unsigned PDF on the contract page for contracts that are not signed or void: built in the browser, laid out like the signed PDF, with blank signature and date lines; nothing is stored
- New contract tags `{{invoice_summary}}` (invoice number, total, every installment with its due date, balance due) and `{{invoice_details}}` (the same with every line item)
- Sessions use the multi-select picker for questionnaires (New Session step 2 and Edit Session), and the Session page has an Add questionnaire button on its Questionnaires card, with a remove button on each row

**Client Portal**
- Questionnaires have a Submitted group with a read-only View answers page (the latest submission per session and questionnaire; matched by email; IP and browser details are never shown)
- The questionnaire form fills in name and email when started from the portal
- Sessions search sits above the filters, full width; gallery chats in Messages show the gallery cover photo, falling back to initials

**Pose Library**
- Delete several poses at once from the selection bar on the Library and Archived tabs, with a confirm dialog; a pose on a shot list is kept and reported

**Admin**
- Storage check can delete leftover files: type the count to confirm, with a second database check and an admin check in the worker
- Accounts that never confirmed their email, never signed in, were not invited, are over 7 days old and own nothing are removed nightly

### Improvements

- Faster galleries list and gallery deletes: indexes on frequently used foreign keys, a duplicate index removed, and security-policy checks rewritten so the database evaluates them once per query
- Helper functions have a fixed search path; two failure-log tables gained primary keys

### Fixes

- The Admin switch for other photographers did nothing; it now works (it refuses your own row)
- A database trigger function could be called by any signed-in user; it no longer can
- Spec and lint fixes found by the full test run: comments, bottom bar, admin toggle (now uses a throwaway account), and 91 lint errors down to 0

### Notes

- Database migrations 174-189: 174-175 (housekeeping: indexes, search paths, policy rewrite), 176 (reply email delay), 177 (admin switch), 178-179 (locked galleries), 180-183 (gallery comments), 184-185 (portal General conversation), 186 (submitted questionnaires in the portal), 187 (template No watermark), 188 (purge of never-confirmed accounts), 189 (trigger function permissions)
- New pg_cron jobs `flush-gallery-comment-batches` and `purge-unconfirmed-signups`; Edge Function `send-message-replies` redeployed
- `r2-worker`: locked gallery checks and the storage check delete route
- New SQL tests 345 (purge of never-confirmed accounts) and 346 (trigger function permissions); updated Playwright specs for comments, the gallery bottom bar and the admin toggle. Run Playwright with `--project=chromium`
- Spam sign-ups: none active (no sign-ups in the last 30 days), so the clean-up job is the only change; a CAPTCHA is on hold until spam returns
- Plaintext gallery passwords and PINs are kept on purpose (Share button copy and the portal show them); anon cannot read them
- Offline forms moved to 1.7.4

---

## v1.7.2 — December 29, 2026

### New Features

**Messages**
- A new Messages section (sidebar, and under More on phones) puts every conversation with your clients in one inbox, with an unread badge, a Source filter, and a thread on the right on computers or its own screen on phones
- Chat with a client about a session from the Client Portal: clients get a Messages page, and sessions show a Messages card with the latest line, who wrote it and an unread count
- Session page: a Messages card with a chat on/off switch per session, a way to start a conversation with the client, the client's photo, and a "Lock this chat" option that ends the conversation without deleting it
- Hide a message from the thread (and unhide it later), and mark conversations read as you open them
- Shot list comments appear in the same inbox, one row per shot list and client
- New messages arrive live on both sides, and the inbox says who wrote the last message
- Bell and push notifications for new messages, updated in place per conversation; a studio reply clears the bell entry
- Reply emails: after you reply and go quiet for about 10 minutes, the client gets one email with a link back to the conversation, unless they have the chat open

**Client Portal**
- A refreshed Client Portal: a new navigation with your logo, counts and a theme toggle, a bottom bar on phones, and a Home page with your next session, what needs attention and recent activity
- Sessions are the centre of the portal: each session shows its galleries, invoices, contracts, questionnaires, shot list and messages in one place, with a map link and a Pending state for sessions that are not booked yet
- Shot lists moved into Sessions, with the same progress, pose grid and locked/unlock card as the photographer's Session page
- Dark logo: add a dark-mode logo on your Profile and the portal uses it in dark theme

**Admin**
- Storage check (Maintenance): a report of leftover files in storage by account
- Accounts: Disable (blocks sign-in, keeps data, reversible) and Delete (disabled accounts only, type the email to confirm)

**Pose Library and Sessions**
- Pose Library opens on folder cards, like galleries, with a gallery-style header and breadcrumb
- Lock a pose folder with a PIN, with a Forgot PIN email and Change/Remove PIN on the Account page
- Tidy up tags, with "Did you mean" suggestions when you create or accept a tag
- Sessions has a Current / Past switch

### Improvements

- Copy buttons in the portal announce what they copy (Password, Download PIN) for screen readers
- Client photos and names show in chat where they are known; the inbox and portal list lead each preview with who wrote it

### Fixes

- Spec and UI fixes found by the full test run: the portal PIN button label, inbox row timing

### Notes

- Database migrations 157-173: 157-162 (messages core, phone menu, unhide, unread counts, live pings, notifications), 163 (shot list threads in the inbox), 164-166 (storage check), 167 (admin accounts), 168 (dark logo), 169-171 (portal sessions and conversations), 172-173 (portal shot list board and details). Migrations 149-156 shipped with 1.7.1 or earlier
- New Edge Function `send-message-replies` (`--no-verify-jwt`); message bell entries, push batching and reply emails run from pg_cron (`flush-message-batches`, `flush-message-replies`)
- `r2-worker`: storage check and pose tidy routes
- New Playwright coverage: `messages`, `session-messages`, `client-portal-messages`, plus updated portal and gallery specs. Run them with `--project=chromium`
- Known gaps: the website "Send us a message" form is not built yet, so website conversations only appear once that form exists

---

## v1.7.1 — December 26, 2026

### New Features

**Pose Library**
- Opens on folder cards with cover photos (plus All poses and Not in a folder); a folder page shows its poses with its own tag chips
- Locked folders: one account-wide 6-digit PIN. Poses in a locked folder are hidden (not blurred) from All poses, search, tag counts and pickers, unless they are also in an unlocked folder. Unlock lasts 10 minutes of inactivity (8 hours at most); 3 wrong tries mean a 5-minute wait. The image server enforces it for previews, originals and AI suggestions, not only the app
- Forgot PIN: a reset link goes to the address recorded when the PIN was set. Account has a Pose PIN row to set, change or remove the PIN (removing it unlocks every folder)
- Folders are chosen like tags, in one field with an inline Create folder, in the pose panel, the upload dialog and bulk Add to folder
- Tidy up on the Tags tab: possible duplicates (keep one, merge, or mark Not duplicates, which is remembered), tags sitting in Other, and tags never used; an optional Find more with AI sends tag names only
- Typing or accepting a new tag offers a similar tag you already have first
- AI new tags name one of your own groups and land there when accepted (shown as in <group>), otherwise Other

**Shot Lists**
- A list that holds a locked pose always has an access code and the code cannot be turned off. Adding a locked pose, copying or opening the link, showing the code, Settings and emailing the list ask for the PIN; locked poses show as Locked tiles. The Client Portal hides that code and says the photographer will send it

**Sessions**
- Current and Past switch with counts. Past is archived sessions plus delivered ones with a session date over 30 days ago, grouped by year (newest open); search and the Status filter look at both. Sessions past their date and not delivered get a days-ago tag and a chip to filter to them. Move a session to Past by dragging it onto the Past tab or from its dots menu

### Fixes

- Replacing a photo also replaces its web-size download (before, downloads kept the old photo)
- Deleting a gallery from its card, or deleting a gallery folder, now removes the photo files too, including web-size copies

### Security & reliability

- Test accounts can no longer send real email: addresses ending @example.com/.org/.net, .test, .invalid, .localhost or .example are dropped by every email function and by the database functions that email through Resend
- Edge Functions called with a shared secret header keep Verify JWT off in `supabase/config.toml`, so a normal deploy no longer turns it back on

### Notes

- Database migrations 147-156. Run them in order before the app and functions go live; 151-155 are the locked-folder work and 156 is the email guard
- New Edge Function `send-pose-pin-reset`; `send-shot-list-email` refuses locked poses without the unlock; all email functions use the shared `_shared/mailGuard.ts`. Deploy the secret-header functions listed in `supabase/config.toml` with that file in place
- `r2-worker`: locked pose enforcement (`X-Pose-Unlock`) on previews, originals and suggest-tags, `/poses/tidy-tags`, new-tag groups, and deleting the web-size copies of deleted photos
- New Playwright coverage: `session-past`, `pose-tag-tidy`, `pose-locked-folders`, `shot-list-locked-poses`, `pose-ai-new-tag-groups`; the pose and gallery-folder specs follow the new screens
- Database behaviour tests 314-319 in `test/sql/`

---

## v1.7.0 — December 20, 2026

### New Features

**Pose Library**
- A new Pose Library page (sidebar, and under More on phones) for your pose reference photos: upload, name and describe each pose, tag it, and archive poses you no longer use
- Folders: put poses in as many folders as you like, filter by folder or "Not in a folder", and add a selection to a folder in one go; deleting a folder keeps its poses
- Tag list: your tags in groups with definitions, a "manual only" option, and counts that open the poses using a tag; renaming a tag onto another merges them on every pose, and deleting a tag takes it off its poses
- AI suggestions (premium accounts): Suggest tags, a name and a description for one pose or a whole selection; nothing is applied until you accept it, one at a time or with Add all suggestions
- Rotate a pose image a quarter turn at a time; the old file is replaced
- Select poses with a long press on phones

**Shot Lists**
- Every session can have a Shot List: add poses from the library (or a whole folder), arrange them in sections by dragging, and add a note to each one. Shot lists are for every account, not just premium
- The New Session wizard ends with an optional Shot List step
- Share the list with a link. Clients join with their name and email, favorite poses, comment on a pose or on the whole list, and add photos of their own ideas (compressed in the browser, with a per-person limit); you approve or reject each one before it joins the list under "From clients"
- Comments read like a chat on both sides, and new messages arrive live
- Per-list settings: link on or off, lock the list (view only), favorites, comments and uploads on or off, approval for client photos, and an optional access code
- Email the list to clients from the card's Share menu, with your own Shot List Email templates (Account -> Templates) and a default
- Reply emails: after you reply in a conversation and go quiet for 10 minutes, everyone who commented there gets one email, unless they've had the list open since; each email links straight to the conversation and has an unsubscribe link
- Shot list activity (favorites, comments, client photos) in the bell, updated in place per person, and as push notifications, each with its own setting
- Client Portal: a new Shot lists page lists the client's shot lists, marks ones they haven't joined yet, shows any access code, and opens the list with their name and email already filled in
- Download PDF: a shoot-day list with a box to tick off each pose, its photo, your note and who favorited it, grouped by section with client photos last, or only the favorited poses

**Galleries**
- Gallery Settings has a Watermark picker: a named watermark, your account default, or No watermark. New uploads use it straight away, and you choose whether to redo the photos already in the gallery, which runs right in Settings with a progress bar. The Watermark dialog on the gallery page can also remove a watermark
- View-only sets and photos: turn downloads off for a set (set menu) or for single photos (photo menu or the selection bar). Clients can still view, favorite and comment, but get no download button and Download all leaves them out; a photo downloads only if both it and its set allow it. Gallery templates and New Gallery can start a set as view only
- Client galleries on phones have a bottom bar: Photos, Sets (a sheet in place of the sideways tabs), Favorites and Download (all photos or just favorites). Each item shows only when the gallery offers it
- Clients can view just their favorites: from the bar on phones, or a My favorites toggle by the set tabs on computers

**New UI (preview)**
- A "New UI" switch in the header shows a redesigned Session page: a title card, sections that fold to one line on phones, and a shot list card with tabs for Poses, From clients and Comments, a settings side panel and a larger pose view. It's optional for now while we collect feedback from photographers

### Improvements

- Admin: an AI usage page with the bill worked out per UTC day, and a per-account AI tagging switch
- Closing a dialog never leaves the page stuck without scrolling
- Menus that open near the edge stay on screen, and pickers (clients, templates, galleries) slide up from the bottom on phones; the invoice editor's More menu uses the shared menu

### Fixes

- Photos (and pose and folder thumbnails) load again after FinalVault has been in the background or offline, without a refresh: image links renew with your login and failed loads retry
- Deleting a photo clears it from client favorites, gallery and folder covers and the activity feed, instead of leaving broken images; existing broken ones were cleaned up
- Removing a folder cover no longer deletes the photo it came from
- Re-watermarking replaces the web-size download as well as the preview (before, downloads kept the old watermark)
- The confirm for deleting a favorites list no longer runs off the screen

### Security & reliability

- Another security review closed direct table access for signed-out visitors: shot lists, galleries and viewer data are only reachable through token-checked database functions, and new database functions start closed
- The admin flag on accounts can only be changed by an admin
- The image server checks a signed-in photographer's token itself
- The image server refuses downloads of view-only photos, for single downloads, instant ZIPs and background ZIPs, even from a direct link
- Dependencies updated with security fixes

### Notes

- Database migrations 122-146 (all live before release except 136): 122 (pose library), 123 (shot lists), 124 (shot list viewer functions), 125 (admin flag protection, already live since November), 126 (pose folders), 127 (Pose Library on the phone menu), 128 (AI tagging for premium), 129 (tag list), 130-131 (suggested names and descriptions), 132 (Admin AI usage), 133 (shot list branding), 134 (profile photos), 135 and 137 (security lockdown), 138 (access code), 139 (live updates), 140 (shot list emails), 141 (notifications), 142 (reply emails), 143 (shot lists in the Client Portal), 144 (deleted photos cleared from favorites and covers), 145 (view-only sets and photos), 146 (No watermark)
- **Run `sql/136_close_session_submission_insert.sql` right after this release is live**; before that it would break the live walk-up submission form
- New Edge Functions `send-shot-list-email` and `send-shot-list-replies` (`--no-verify-jwt`); `send-activity-push` gains a `shot_list` mode (`--no-verify-jwt`). Reply emails and shot list pushes run from pg_cron every minute and use the `activity_push_secret` Vault secret
- `r2-worker`: `/shot-list-upload`, `?shot_list=` previews for shot list viewers, `/poses/suggest-tags` (Workers AI, `@cf/google/gemma-4-26b-a4b-it`), JWT verification, the view-only download check (`fv_download_blocked_keys`), and `/upload` counting only the size difference when a web-size copy is replaced
- New dependency: `jspdf` (loaded only when a PDF is made)
- New Playwright coverage: `pose-library`, `pose-ai-suggest`, `pose-names`, `pose-rotate`, `pose-tag-list`, `shot-list-editor`, `shot-list-wizard`, `shot-list-page`, `shot-list-notifications`, `shot-list-pdf`, `client-portal-shot-lists`, `session-new-ui`, `scroll-lock`, `download-blocking`, `gallery-bottom-nav`; worker tests `downloads` and `upload`. Test viewers use example.com addresses, which reply emails never mail
- Database behaviour tests 275 and 280-312 in `test/sql/`
- Test-only fix: the Gallery Templates tests match the New button exactly (the header's New UI switch came first)

---

## v1.6.1 — November 13, 2026

### Fixes

- Contract formatting: the Markdown a template is written in (## headings, **bold**, *italic*, "- " bullets, "1. " numbered lines) was only rendered in the template editor's Preview; everywhere else showed the raw symbols. It now renders in Send Contract's review step, on the contract page, on the client's signing page and in the signed PDF. Numbered lines keep the number that was typed, plain all-capitals lines read as sub-headings everywhere, and the saved contract text (and its signature hash) is unchanged
- Signed contract PDFs: characters the PDF font can't draw (emoji, arrows) become "?" instead of failing the PDF, and a section title is no longer left alone at the foot of a page

### Security

- `generate-contract-pdf` only checked that an Authorization header was present; it now requires the caller to be the contract's photographer (building the PDF also emails it to both parties)

### Notes

- Shared renderers: `src/utils/markdown.js` (screens and the template Preview) and `supabase/functions/_shared/contractMarkdown.ts` (PDF)
- Edge Function redeployed: `generate-contract-pdf`. No database changes
- New Playwright coverage: `contract-markdown`

---

## v1.6.0 — November 1, 2026

### New Features

**Invoicing**
- Invoices replace the old fee, retainer and balance fields on sessions. Each invoice has line items (quantity × price, each taxable or not), an optional discount and tax rate, notes for the client, and a payment platform; totals are computed by the database, so every screen shows the same numbers
- An Invoice Catalog in Account -> Invoicing holds your standard items and prices; lines added from it follow later price changes unless you change the price on that line. Items in use can be archived, not deleted
- Payment schedules: split an invoice into installments (retainer + balance, or any number) with their own due dates. Logging a payment fills them in order; paid installments lock, and an invoice's items, client, tax and discount lock once any payment is logged (void and duplicate to reissue)
- Invoice templates: saved sets of items, tax, discount, notes and a schedule pattern (percentages with due-date rules like "14 days before the session"). Apply one to any invoice, or start the New Session wizard's Invoice step from one
- Invoices can be standalone or belong to a session; Session Detail lists a session's invoices, and the Sessions board shows Paid, Partly paid, Unpaid and Overdue from them
- Send dialog: edit the recipient for that send, pick an email template, adjust the subject and message (variables already filled in), attach the PDF, or Mark as sent without emailing. Send reminder for anything still owed, and Email invoice again from the menu. Every email is logged on the invoice
- Invoice emails include the invoice summary, a Pay button straight to your Venmo, PayPal, Cash App or Ko-fi page with the amount filled in (or your Zelle address), and a View online button for clients who have a portal link. Replies go to your business email
- Invoice Emails and Payment Reminders templates in Account -> Templates, each with a default
- Download PDF from the invoice editor or the Client Portal, generated fresh with the current payments. A "Logo on invoices" setting lets you use a version of your logo made for light backgrounds (or copy your website's dark logo)
- Bookings from Signup Pages create a draft invoice for the new session: from the shoot type's linked invoice template, or its price with the retainer as the first installment
- Contract templates gain {{invoice_number}}, {{invoice_total}}, {{invoice_first_payment}}, {{invoice_final_payment}}, {{invoice_final_due_date}}, {{invoice_balance_due}} and {{invoice_due_date}}, filled from an invoice picked when sending. Saved templates using the old fee variables were switched over; any still using {{retainer_amount}} are flagged

**Financials**
- New Financials page: Collected this year, Outstanding, Overdue and Drafts at a glance (each card filters the list), and every invoice with search, status, client and date filters and sorting
- Export payments as a CSV for any date range (void invoices left out unless you include them)

**Client Portal**
- A new Invoices section: what needs paying (with a Pay button for the amount due now) and what's paid, plus a page per invoice with items, schedule, payments received, notes and a PDF download

### Improvements

- Choose which 4 pages sit on the phone menu bar (More -> Customize menu); the rest live in the new More sheet
- Contract templates: {{session_start_time}} and {{session_end_time}}, and all session variables now listed in the picker
- Inserting a variable or using a formatting button keeps the template editor scrolled where you were

### Security & reliability

- A full security review before this release closed every place a public page could read other photographers' data: galleries, contracts, sessions, questionnaires, viewer activity and photos now go through token-checked database functions; the image server only serves the shared gallery's own files; every value placed in an email is escaped; HSTS is on
- The test suite runs in parallel against per-worker accounts (about 21 → 7 minutes)

### Notes

- Database migrations 107-121: 107-110 (invoice tables, totals views, rules, catalog seed), 111 (`save_invoice`, `duplicate_invoice`), 112 (invoice templates), 113 (`mobile_nav_items`), 114 (session fee fields → invoices, re-run at release), 115 (portal invoices in `get_client_portal_data`), 116 (backdate migrated invoices' sent date, re-run after 114), 117 (invoice logo), 118 (invoice email templates and send log), 119 (contract template variable swap), 120 (booking draft invoices; `signup_shoot_types.invoice_template_id`), 121 (schedule-total check runs as its owner, so anonymous bookings commit)
- Security audit migrations 096-106 shipped to production before this release
- New Edge Functions `invoice-pdf` and `send-invoice` (JWT verification on; both check ownership or the portal token and password themselves); shared code in `supabase/functions/_shared/invoicePdf.ts` and `invoiceEmail.ts`
- The old session fee columns stay in the database untouched; nothing reads them
- New Playwright coverage: `invoices`, `invoice-editor-more`, `invoice-catalog-templates`, `invoice-settings`, `session-invoices`, `client-portal-invoices`, `client-portal-invoice-pdf`, `booking-invoices`, `mobile-nav-customize`, `contract-variables`; shared helpers in `tests/fixtures/invoices.js`. No test sends a real invoice email (the send function is intercepted)
- Database behaviour tests for the invoicing migrations in `test/sql/` (run `test/sql/run.sh` against a local Postgres)

---

## v1.5.17 — October 10, 2026

### New Features

**Client reviews**
- Request a review from any private session's new Review card -- by email, or with Copy link to send it yourself. Event (walk-up) sessions don't get reviews
- Clients write their review on a page branded like your booking pages (your logo, colors, and the session gallery's cover), optionally pick a photo from the session's galleries, and agree to it appearing on your website
- Suggest a photo when requesting: it starts selected on the client's page, and they can pick another or none
- Edit a sent request (the name shown on the review and the suggested photo) and Save without emailing, or Save & resend; Cancel a request before the client answers and its link stops working
- Approve, edit, or reject a waiting review right on the session's Review card, or from the new "Waiting for approval" panel in the Website editor's Testimonials section. Approved reviews go to the top of your Testimonials with a Review tag; edits only change the published copy, and Restore original brings back the client's own words
- The Review card follows each request through Requested, Waiting for approval, Published, Removed from website, or Not published
- Client Detail lists every review from that client across all their sessions
- Review Request Templates in Account -> Templates, with variables (client name, session name, type, date, studio and photographer name) and a default; every account starts with three: After-session thank you, Convention follow-up, and Friendly reminder
- New review alerts in the bell, push, and email, each opening the session's Review card. A new Email Notifications section in Account -> Notifications can turn the email off

### Improvements

- The notification bell now updates live: new bookings, inquiries, contracts, reviews, and gallery views, favorites, comments, and downloads appear without refreshing, and it catches up when you come back to the tab or wake your computer
- "Insert variable" in template editors now inserts where your cursor is, including Subject lines on Email and Review Request templates
- The Website editor's testimonials table is easier to read: the photo column fits its photo, quotes show two lines, and session types use a darker gray

### Bug Fixes

- Fixed the Website editor opening with unsaved changes (Save already enabled) for accounts with pricing packages saved before v1.5.16

### Notes

- Database migrations 086-094 were applied before release: 086 (review requests, submissions, templates, and RPCs), 087 (`review_image_access` for the worker), 088 (cover and chosen photo on reopened review links; richer photographer email), 089 (reviews use every gallery linked through `session_galleries`, not just `sessions.gallery_id`), 090 (starter Review Request Templates for every photographer, plus a signup trigger), 091 (suggested photo, `cancel_testimonial_request`, private sessions only), 092 (`gallery_activity_log` added to the `supabase_realtime` publication), 093 (review notifications link to the session), 094 (`email_notification_preferences`)
- `r2-worker` gains a `?review_token=` preview mode (`reviewImageAccess` middleware) that serves only the session's own gallery covers and previews, as private responses; deployed via `wrangler deploy`
- New Edge Function `send-testimonial-push`, deployed with `--no-verify-jwt`; its shared secret is `TESTIMONIAL_PUSH_SECRET` (function) / `testimonial_push_secret` (Vault)
- Fixed right after release (migration 095): the review request email linked to final-vault.app even for photographers with an active custom domain; it now uses the custom domain, matching Copy link and every other client email (`fv_public_base_url`, the SQL counterpart of `getPublicBaseUrl.ts`)
- New Playwright coverage (37 tests): `review-page`, `review-image-access`, `review-requests`, `review-approval`, `review-request-templates`, and `review-notifications`, with shared helpers in `tests/fixtures/reviews.js`. None of them send email: requests use Copy link or are inserted directly, and specs that use the real submit turn the New review email off
- Test-only fixes: `questionnaire-editor` scopes its New Template button to the Questionnaire section, and `inquiry-signup-pages` uses unique page titles

---

## v1.5.16 — September 28, 2026

### New Features

**Website pricing**
- Group packages into optional categories (e.g. "Conventions & Cosplay", "Weddings"), each with its own heading, intro line, and a shared "every package includes" list shown once instead of repeated on every package -- categories are drag-reorderable, and packages move between them with a Category dropdown
- New Price label ("Starting at") and Price note ("+$30 per additional person") fields, shown above and below the price so the price itself stays short
- New "What's included" list per package, rendered as bullets in every layout
- Mark a package as Most popular from its ⋮ menu (one per category) -- the badge shows in every layout, and the Featured layout highlights the marked package
- Add a Book button to any package, linking to a specific signup page or to your all-sessions page, with an optional custom label -- the button hides automatically if the linked signup page is deleted, deactivated, or hidden, so it never leads to a closed page
- Drag to reorder packages, and duplicate a package from its ⋮ menu

**Website photos**
- Drag to reorder hand-picked Gallery photos and Hero slideshow and mosaic images -- slideshow order is the order it cycles through
- Hand-picked Gallery photos now adjust their focus point right on the same tiles you reorder, instead of in a separate grid

### Improvements

- The Featured pricing layout only auto-highlights the middle package when there are no categories -- with categories, only packages you've marked Most popular are highlighted
- Book buttons line up across each row of pricing cards
- The Compact pricing layout keeps every description aligned, with the Most popular badge under the package name and an outlined Book button
- A category with no packages shows a note in the editor that it's hidden on your site until it has one
- Packages missing a name or price are no longer shown on your site (previously an abandoned editor entry could render as a blank card)

### Bug Fixes

**Downloads**
- Fixed "Download All" failing with a server error on large galleries (roughly 160+ photos) -- no download job was created and no email was ever sent, so clients never received their photos
- Fixed queued (large-gallery) downloads never appearing in your activity feed, bell, or push notifications
- Fixed expired ZIP downloads staying "Ready" in the Zip Job Monitor forever -- expired jobs are now marked expired automatically every hour, and the monitor never shows "Ready" next to "expired"

**Website**
- Fixed long pricing content (a long price or description) pushing the pricing grid off screen, especially on mobile
- Fixed Book buttons and the Compact layout's Book link showing the wrong text color against your accent color
- Fixed an accidentally added empty package getting stuck open in the editor with no way to remove it
- Fixed the Category and Booking link dropdowns in the package editor rendering a different size from the fields beside them

### Notes

- Database migrations 084 (hourly `pg_cron` expiry of stale `zip_jobs` rows) and 085 (`microsites.pricing_groups`, plus `package_booking_tokens` from `get_site_by_hostname`, written against the live function definition) were applied before release
- The large-download fix is in `r2-worker` (batched image cross-check in `POST /zip-jobs`) and deploys separately via `wrangler deploy`
- Fixed a race in the website editor's initial load that could discard an edit made immediately after the page opened -- only reproducible in development builds (React StrictMode), but the cause of several flaky editor tests
- Test-only fixes: the inquiry-booking calendar tests no longer depend on a hardcoded September 2026 availability window, and the microsite Testimonials toggle test is now state-driven
- New Playwright coverage: `microsite-pricing.spec.js` (categories, Most popular, booking links, legacy packages) and `microsite-photo-order.spec.js` (hand-picked photo reordering)

---

## v1.5.15 — September 28, 2026

### Improvements

**Session Location field**
- Rebuilt on Google's current Places component (the previous one is deprecated), styled to match the rest of the app -- fixes suggestion lists rendering with broken icons and no readable text on some phones

**Mobile**
- "Insert template" in the gallery email composer now uses the same searchable picker as Send Contract, instead of a cramped icon grid in a bottom sheet

### Bug Fixes

- Fixed the gallery access page's email field not offering your browser's saved-email autofill
- Fixed the Start/End time dropdown being clipped by the New/Edit Session modal's scroll area, on desktop and mobile
- Fixed selecting a street address (rather than a business) in the Location field saving only the street line, dropping the city and state

### Notes

- The Places API key now needs "Places API (New)" enabled in Google Cloud and added to the key's API restrictions, alongside the existing Maps JavaScript API and Places API entries
- Test-only fixes: reschedule and walk-up test fixtures no longer depend on hardcoded dates or times of day, `onboarding.spec.js` no longer double-navigates on setup, and `client-detail-portal-password.spec.js` now requests all users when looking up the test account

---

## v1.5.14 — September 9, 2026

### New Features

**Templates**
- Editing any template (Email, Contract, Gallery, or Questionnaire) now opens in a centered popup instead of swapping the page in place
- Email templates can now be duplicated, matching Contract and Gallery templates
- Questionnaire template editing now saves everything -- header text, questions, and all -- together in one step; Cancel discards the whole draft, nothing partially saves

**Questionnaire Submission Page**
- Redesigned to match your booking pages -- shows your studio's real logo, accent color, and theme instead of generic default styling
- Add a cover photo to any questionnaire template, with a focal point picker; falls back to a themed illustrated pattern when none is set
- Shows the session type as a small label above the title

### Improvements

**Mobile**
- Both gallery lightboxes (your own galleries and your microsite) now support swipe gestures -- touch swipe and two-finger trackpad swipe
- Renaming an image, folder, or gallery set now opens a centered popup instead of editing inline

### Bug Fixes

- Fixed the public inquiry-booking calendar allowing selection of dates that have already passed
- Fixed a background database-request loop that could occur while the Templates page was open
- Fixed ghost menu icons overlapping the bottom navigation bar on the Bookmarked page on mobile
- Fixed background scrolling behind open modals on iOS Safari
- Fixed the Move/Download picker popups sometimes rendering confined to a single image card instead of centered on screen

---

## v1.5.13 — September 7, 2026

### New Features

**Booking Confirmations**
- New "You're confirmed!" email sent when a session moves from Inquiry to Booked, with a calendar (.ics) attachment now that the date is locked in -- applies to any session that started as an inquiry (signup-page submissions or manually created sessions); slot-based bookings are unaffected since those already confirm instantly at claim time

**Notifications**
- Push notifications now cover four more events: new inquiries, client favorites, client comments, and client downloads, each independently configurable
- Favorite and download push notifications now batch into one combined notification per browsing session instead of one per click, with a configurable quiet period (default 5 minutes)
- New Bell Notifications settings section -- independently controls what shows in the in-app bell, separate from push and the daily digest
- All three notification settings sections (Bell, Push, Activity Digest) now have a master on/off switch in their header

**Premium Features**
- Custom Domain and Microsite are now gated by storage tier, enforced both in the UI and on the backend -- losing access doesn't delete any existing configuration; a downgraded photographer's client-facing links keep working via a redirect to final-vault.app, only the custom branding and microsite itself stop working

### Improvements

**Notifications**
- All email and bell/push notification time displays now consistently show a full time range instead of just a start time

**UI**
- Sidebar, header, and footer now stay fixed on screen -- only the main content area scrolls
- Every page now shows a real, specific title in the browser tab instead of a generic "FinalVault" everywhere
- The custom-domain microsite favicon now applies across every page on that domain, not just the homepage

### Bug Fixes

**Emails**
- Fixed a stale pre-migration email domain still in use on the original booking confirmation and photographer notification emails -- all outgoing email now consistently sends from mail.final-vault.app

**Notifications**
- Fixed a gap where re-enabling a bell notification type after it had been off could flood the bell with the entire backlog that piled up while it was off

**UI**
- Fixed the browser tab title on a shared gallery link always showing "FinalVault" instead of the gallery's own name

---

## v1.5.12 — September 3, 2026

### New Features

**Sign-ups**
- Signup pages can now be hidden (removed from the default list without deleting) or permanently deleted, both from a ⋮ menu on each card, with a confirmation that shows exactly what's affected
- Recurring slot generation now supports picking specific days of the week within a date range, instead of generating a slot for every single day in the range
- New inquiry-based signup page type -- clients pick a date and a preferred time within one or more photographer-defined availability windows (days of week, date range, time range) instead of a fixed slot grid; submissions land directly as sessions in the Inquiry column
- Inquiry pages support a configurable buffer between bookings and an optional daily submission cap, both enforced server-side, with the public calendar reflecting real-time availability

**Microsite Testimonials**
- Redesigned the testimonials list as a paginated, drag-to-reorder table, replacing the old unpaginated card list
- Testimonials can now have a photo uploaded directly, alongside the existing "choose from gallery" option

### Improvements

**Image uploads**
- Studio logo, dark logo, about photo, and testimonial photos are now resized and converted to WebP client-side before upload, meaningfully reducing file size with no visible quality loss

**Emails**
- Inquiry submissions now send a client confirmation and a photographer notification email, styled to match the existing booking emails
- Booking confirmation, reschedule, and inquiry emails now include the same social/payment icon row already used in gallery-delivery emails, closing a styling gap between email types

### Bug Fixes

**Sign-ups**
- Fixed the all-sessions aggregate booking link showing "No upcoming times open" for inquiry-based pages, which have no pre-generated slots for it to check
- Fixed the delete-confirmation dialog always showing generic wording for inquiry pages instead of a real count of affected sessions

**Microsite Testimonials**
- Fixed deleting a testimonial not cleaning up its uploaded photo from storage if the photo was uploaded directly rather than chosen from a gallery

---

## v1.5.11 — September 1, 2026

### Bug Fixes

**Microsite Testimonials**
- Fixed the Spotlight layout's transition being abrupt instead of smooth -- rebuilt as a true cross-slide, with the outgoing and incoming testimonial sliding together fully off and on screen instead of jump-cutting
- Fixed the Ticker layout scrolling at a fixed speed regardless of content length; it now paces itself to the actual content and pauses on hover so it can be read
- Fixed testimonials left incomplete in the editor (started but never finished) rendering publicly as an empty quote and a blank name
- Added a Cancel button to the testimonial editor -- previously, starting a new testimonial with no way to back out left it stuck open indefinitely; an incomplete entry is now also dropped automatically on Save instead of ever reaching the public site
- Restyled the Spotlight layout's prev/next navigation as padded circular buttons that no longer shift position as testimonial length changes
- Fixed the Stack and Paired layouts stretching a lone card on an incomplete last row to fill the extra width, instead of keeping it centered at its normal size
- Fixed the Testimonials section header sitting misaligned relative to the content below it

**Microsite Editor**
- Fixed the "Choose from Gallery" image picker loading thumbnails slowly, one at a time, via individual authenticated fetches -- thumbnails now load in parallel like the rest of the app

**Microsite Layout**
- Normalized section max-width across the site's layout containers (previously inconsistent between 640px and 680px) to a single 1180px, so content no longer feels cramped on wider screens

---

## v1.5.10 — August 31, 2026

### New Features

**Microsite favicon**
- Upload a custom favicon for your microsite (Website → Content → Branding) -- shown in the browser tab when clients visit your custom domain, instead of always showing the FinalVault icon

**All-sessions booking link**
- A single copyable link (Sessions → Sign-ups) that aggregates every one of your active Signup Pages -- share one link instead of a separate one per event
- Auto-redirects straight to the booking page when only one session is currently open
- Shows a chooser listing each open session with its title, venue, and dates when more than one is open; sessions with no open times left still show, marked as such, instead of disappearing

---

## v1.5.9 — August 31, 2026

### New Features

**FinalVault Microsite**
- A full one-page website for your studio, live at your custom domain -- Hero, About, Gallery, Pricing, Testimonials, and Contact sections, each with multiple layout variants to choose from
- Seven built-in color themes plus a full custom accent color picker, with automatic contrast handling so text and buttons stay readable against any color you pick
- Live preview while you edit, on both desktop (side-by-side) and mobile (a dedicated full-screen preview you can jump in and out of)
- Section-by-section visibility toggles -- turn any section on or off, and its editing fields hide too so it's always clear what's actually live
- "Book a Shoot" can link directly to one of your existing booking pages
- Editing your site from a phone has its own dedicated bottom navigation (Content / Design / Preview), instead of a desktop-only layout that didn't fit a narrow screen
- Social media links, an optional dark-mode logo, and precise focal-point control over how every photo crops throughout the site

**Social share previews**
- Sharing your microsite link on Instagram, iMessage, or Facebook now shows a real preview card with your studio name, a description, and your actual hero photo -- instead of a blank or generic-looking link

**Account page**
- The Custom Domain and Website sections were reorganized for clarity -- status now lives consistently in each section's header, and "Manage website" is disabled until a custom domain is configured, since the site has nowhere to go live without one

---

## v1.5.8 — August 23, 2026

### New Features

**Web-size ZIP downloads for large galleries**
- Web-size (watermarked) ZIP downloads for large galleries (over 25 images or 250MB) now process in the background too, matching the behavior full-resolution downloads already had since v1.5.7 -- you'll get an email with a download link when it's ready instead of waiting on the page.
- Repeated download requests for the exact same set of photos reuse an already-prepared ZIP instead of rebuilding it from scratch, so a second person requesting the same download gets it almost instantly and no extra storage is used.

**Post-submission redirect for questionnaires**
- Send people somewhere after they submit a questionnaire -- your Instagram, a Google Reviews link, your website, anywhere -- with an optional short auto-redirect countdown instead of requiring a click.
- Destination can be picked from your existing Account > Social Links, or entered as a custom URL.

**Zip job monitor (Maintenance)**
- New admin tool showing recent hi-res and web-size download jobs across all galleries -- status, real file size, and whether each was a fresh build or reused an existing file (dedup). Supports manually expiring a completed download early to free up storage, including any other download links that pointed at the same file.

### Bug Fixes

- Fixed a progress indicator during large-gallery ZIP preparation that could appear frozen even though work was still progressing in the background
- Fixed an accessibility issue where paginated list views could render every row twice in the page (once visibly, once hidden) -- screen readers would announce duplicate content
- Fixed a rare timing issue where switching filters on a paginated list in quick succession could briefly show results from the previous filter instead of the current one

---

## v1.5.7 — August 23, 2026

### New Features

**Large gallery downloads**
- Full-resolution ZIP downloads for large galleries (over 25 images or 250MB) now process in the background -- you'll get an email with a download link when it's ready, instead of waiting on the page or risking a timeout. Available both from a client's gallery page and from your own dashboard.
- Smaller galleries keep the same instant download as before -- nothing changes there.
- Download links stay valid for 7 days.

### Bug Fixes

- Fixed a progress indicator during full-resolution ZIP preparation that could appear stalled instead of showing that work was still in progress

---

## v1.5.6 — August 21, 2026

### New Features

**Custom domains**
- Point your own domain (e.g. `book.yourstudio.com`) at client-facing links instead of the default FinalVault domain -- covers gallery, booking, client portal, and questionnaire submit links, in both the app and the emails that carry them
- Guided setup: registrar-specific CNAME instructions for GoDaddy and Squarespace Domains (verified against each platform's own current docs), a generic fallback for everyone else, and automatic + manual status checking while DNS propagates
- Plain-language error messages when DNS isn't configured correctly yet, instead of raw Cloudflare error text
- Confirmation required before removing a configured domain

### Infrastructure

- Migrated the app's primary domain from `finalvault.dockercapphotography.com` to `final-vault.app`; every existing link continues to resolve indefinitely, nothing was redirected or retired
- Email sending moved to a dedicated subdomain (`mail.final-vault.app`) with fresh SPF/DKIM/DMARC, isolated from the app's own domain

### Bug Fixes

- Fixed an invalid email at a client gallery's entry screen showing a dead-end "Gallery unavailable" message with no way to correct it and try again
- Fixed the service worker crashing entirely in local development -- an offline-navigation feature added in v1.5.5 threw on a URL that's only precached in production builds, which silently killed everything registered after it in the same script, including push notification handling
- Fixed `navigator.serviceWorker.ready` having no timeout anywhere it was awaited -- if service worker registration ever failed for any reason, the entire Push Notifications section would vanish permanently with no error shown
- Fixed 3 pre-existing signup-booking end-to-end tests that had been failing since their fixture dates passed into the past; timezone-safe fixture generation replaces the hardcoded dates

---

## v1.5.5 — August 19, 2026

### New Features

**Sign-Ups**
- Detail modal redesigned around two tabs -- Booking Slots (default) and Session Settings -- instead of one long scrolling page
- Cross-day search by client name/email finds a booking across every day on the page at once, instead of hunting through the day accordion; results open the same actions sheet Live Status already uses (notes, no-show, reschedule)
- Slot generator (both the date-range generator and manual single-slot add) collapsed behind a link instead of always taking up space
- Questionnaires can be assigned to a shoot type at creation time, not just afterward
- Per-shoot-type price and deposit/retainer amount, shown on the public booking page and carried into the resulting session automatically; a page-level toggle controls whether pricing is shown publicly at all

**Galleries**
- Tags assignable directly on the Gallery Info step at creation, not just afterward
- Quick Edit (title, client, event name/date, notes) reachable from both the gallery detail page and the dashboard card's ⋮ menu, without opening full Settings
- Per-folder sort persistence -- each folder can pin its own sort order, or fall back to an account-wide default
- Gallery collections/set tabs now always show, even when a gallery has only one set, for visual consistency
- Notifications for views, downloads, favorites, and comments are now clickable and take you straight to the relevant gallery

**Account**
- Zelle added as a payment option under Account → Links

**Mobile**
- Every "⋮" menu across the app (galleries, folders, images, client favorites, gallery sets) now opens as a bottom sheet on mobile instead of a dropdown that could run off-screen near an edge -- all sharing one underlying component, so this is consistent everywhere rather than page-by-page
- A menu with several options shows as a 3-column icon grid; a menu with just one option shows as a single full-width row
- Any "Delete X" action now confirms in the same sheet you tapped it from, instead of closing and showing a separate confirmation elsewhere -- including folder deletion, which shows the real number of subfolders/galleries that would also be removed (fetched live, with a brief loading state) rather than a generic warning
- Choosing from a longer list within a menu (e.g. moving an image to a different set) now opens the same reliable picker pattern already used for moving a gallery to a folder, instead of a cramped inline flyout

### Bug Fixes

- Fixed single-image web-size downloads intermittently failing on large originals -- the single-image path was missing a parameter the bulk download path already had, causing it to fall back to a much slower in-browser conversion instead of the pre-generated file
- Fixed a client's favorites/comments/selections splitting across two separate identities if they revisited from a different device or browser -- viewer records are now matched by gallery + email before creating a new one
- Fixed newly uploaded images sometimes sorting in the wrong order when filenames included numbers (e.g. "-10" sorting before "-2")
- Fixed the Getting Started checklist appearing on a genuine data-load error, indistinguishable from a brand-new account
- Fixed the client contact avatar's "Upload photo / Choose from gallery" dropdown getting clipped on shorter client cards; added one-tap copy buttons to email, phone, and address
- Fixed a session's start/end time occasionally showing as "--" when it came from a signup booking that landed off the normal 15-minute grid
- The gallery share email now pre-fills the "To" field with the linked client's email when one exists
- The app now falls back to the cached shell instead of the browser's default offline error page when reloaded without a connection

---

## v1.5.4 — July 28, 2026

### New Features

**Live Status page**
- Day-timeline view alongside the existing list -- hour-scale layout showing real gaps between shoots, Google Calendar-style solid blocks, and a red now-line. Toggle between List and Timeline any time
- Reschedule an existing booking -- move it to a different open slot (optionally a different shoot type, for a client upgrading their booking) or set a custom time outside the pre-generated slot grid entirely. Available from both the Live Status actions sheet and Sessions -> Signups. Won't offer or accept a time that conflicts with another real booking; optionally emails the client an updated confirmation with a fresh calendar invite
- All slot times now show as a full range everywhere on this page (and in the Reschedule modal, and on the Sessions page), instead of just a start time
- The page no longer shows open slots that could never actually be claimed because they overlap a different booking

**Notifications**
- New in-app notification bell entry for signup slot claims, alongside the existing gallery-activity and pending-contract sources
- Push notifications now cover contract-signed and questionnaire-response events, not just claims -- each configurable independently from Account -> Notifications

**Sessions**
- Sessions, Clients, and individual Contract/Session detail pages now update live via realtime, instead of requiring a manual reload to see changes made elsewhere
- Session cards and rows now show the actual booked time, not just the date

### Bug Fixes

- Fixed gallery cover images and the account avatar failing to load -- a stray, long-outdated copy of the R2 Worker at the repo root was silently picked up by a Wrangler deploy run from the wrong directory, deploying incomplete code missing several routes

---

## v1.5.3 — July 24, 2026

### New Features

**Live Status page**
- Real push notifications for slot claims -- works even with the app closed or backgrounded, not just while the Live Status tab is open. Enable per-device from Account -> Notifications, with a list showing which devices are currently subscribed
- A short audio chime now plays alongside the existing vibration when a slot is claimed, closing the gap on iOS where the Vibration API itself is blocked

**Account**
- New Maintenance tab (visible to admins for now) with a one-time tool to backfill the web-size JPEG for any image that predates automatic generation at upload time

### Bug Fixes

- Fixed web-size ZIP downloads -- both the client share-link "download all" and the admin bulk download -- failing outright whenever a gallery had high-resolution downloads disabled. The download loop was requesting raw, full-resolution bytes even when building a web-size archive, which incorrectly required hi-res download permission for a feature that never delivers hi-res files. Both now use the same server-side resize/watermark pipeline as the single-image "download web-size" button, and no longer duplicate that processing in the browser
- Fixed large ZIP downloads silently dropping images partway through the batch by exceeding the download endpoint's rate limit with no backoff. Both download loops now pace requests to stay under the limit and retry automatically on a rate-limit response
- Fixed the R2 Worker's CORS preflight response not being cached by the browser, which was roughly doubling the number of network requests on any download flow

---

## v1.5.2 — July 23, 2026

### New Features

**Live Status page**
- "Happening now" card at the top of the page shows the current time and whichever session is active right now (or the next upcoming one, with a countdown), refreshing automatically -- independent of whichever day tab is currently selected
- Tap an open slot to register a walk-up client on the spot (name, email, phone, pronouns) -- calls the exact same `claim_signup_slot` RPC the public booking page uses, so the resulting client match/create, session creation, questionnaire assignment, and confirmation/notification emails are identical to a normal signup
- "Mark as no-show" frees a claimed slot back to open without touching the client or session records, which stay in your history
- Private, photographer-only notes per slot -- never shown to the client
- Search by name or email, and a "Booked only" filter, both via the same shared Filters & sort component used across the rest of the app
- Quick call/text/email actions directly on each claimed slot; consolidated into a single "Contact" action sheet on mobile, kept as three separate icons on desktop where there's room
- The Live/Reconnecting badge is now a tappable manual refresh, with a spinner and a minimum visible duration so the tap always registers as "something happened"
- Desktop-only anchored popover (matching the app's existing Filters & sort pop-up pattern) for slot actions and walk-up registration, instead of a mobile-style slide-up sheet; mobile keeps the sheet

**Contracts & Questionnaires**
- Session Detail now shows who a contract or questionnaire was last sent to and when, via a new `questionnaire_sends` table tracking every send

**Client linking**
- Galleries now support linking multiple clients at creation time, matching what Gallery Settings already supported after the fact
- Gallery Detail's linked-client badge now reads from `gallery_clients` (the real source of truth since the multi-client migration) instead of the legacy, single-client `client_id` column

**Account**
- The Profile page's street address field now uses the same Google Places autocomplete already used for client and session-venue addresses elsewhere in the app -- picking a suggestion auto-fills City/State/ZIP, which stay separately editable

### Bug Fixes

- Fixed the contract Preview pane always showing the original template text instead of your edits after switching back from Edit
- Fixed the folder card's ⋮ dropdown menu (Rename/Set Cover/Move/Delete) getting clipped or rendering behind other content on mobile
- Fixed a long modal title (e.g. a signup page name) overflowing past the modal edge instead of truncating -- a shared-component fix, so it covers every modal in the app
- Fixed "Mark Paid in Full" showing on a session with no fee, retainer, or balance set
- Fixed a session's linked client not refreshing on the page immediately after attaching one via Edit Session
- Fixed the contract status line showing a raw, sometimes-incorrect database value instead of a readable label (the mapping referenced a status value that doesn't exist in the schema)
- Fixed the signup page detail modal's link/copy/status row overflowing on desktop, and its mobile Live-status/Active row spacing
- Fixed the "Add shoot type" and shoot-type edit rows cramming six controls into one unbreakable row on mobile instead of stacking

### UI Polish

- Removed the account-level "Booking emails" section, superseded by the per-signup-page note fields added in v1.5.0
- Removed the green "filled in" dot next to Payment/Social links
- Relocated "Clear all open slots" out of the generate/add-slot row and into the Slots-by-day section header, where it reads as an intentional action rather than an afterthought
- Fixed cramped mobile layouts in the Client Portal's password and generate-link rows, the Account Profile page's business-info grids, and the Gallery Templates list row

---

## v1.5.1 — July 21, 2026

### Bug Fixes

- Fixed the Sign-ups view being completely unreachable on mobile: `PageHeader`'s `extra` slot (used for Sessions' Board/List/Sign-ups toggle and Dashboard's grid Display control) was only ever rendered in the desktop toolbar -- not deprioritized, genuinely absent from the DOM on small screens. Both now render inside the mobile Filters & sort sheet instead, where they're actually reachable; desktop is unchanged, since it was never broken there
- Fixed the Sign-ups view toggle and Dashboard's grid-size control stretching and wrapping awkwardly when first moved into the Filters & sort sheet -- both now use different, appropriately-sized styling on mobile (a full-width flexible pill, matching the sheet's own width) versus desktop (compact, fixed-width, matching their original toolbar appearance)
- Fixed several layout areas inside the Signup Page detail modal that didn't adapt to narrow phone screens: the venue link/copy/live-status/active-toggle row, the slot generator's date and time fields, and the manual-add/clear-all-slots row were all using fixed multi-column layouts that caused text truncation and cramped controls on mobile -- all now stack to a single column below the desktop breakpoint

### UI Polish

- Dashboard's grid-size control is now a direct two-option Small/Default toggle on mobile (matching Sessions' Board/List/Sign-ups toggle) instead of a menu that had to be opened first -- Large is omitted there specifically, since it renders identically to Default at that width

---

## v1.5.0 — July 21, 2026

### New Features

**Session Signup Pages (booking module)**
- A photographer-facing "Sign-ups" workspace (new tab alongside Board/List on the Sessions page) for creating public, shareable booking pages -- build one per event, each with its own venue, timezone, shoot types, and time slots
- Public booking page (`/book/:token`) with a 3-step flow (shoot type -> time -> contact details) -- the shoot-type step is skipped automatically when a page only has one type
- Slots grouped by day and shown in the venue's own local time regardless of the visitor's device timezone or location
- Optional per-page "booking page description" shown to clients above the shoot-type options, and separate per-page "confirmation note" / "notification note" fields for customizing the email content without a code change each time
- Optional pronoun collection on the booking form, using the same list already used elsewhere in the app
- Slot generator supports both a single day and a date range (generate the same daily pattern across multiple consecutive days in one action), plus a manual single-slot add for one-off exceptions, and a "clear all open slots" bulk action that never touches already-claimed slots
- **Double-booking prevention enforced at the database level** -- a Postgres exclusion constraint blocks two *different* shoot types (e.g. a 60-minute slot and an overlapping 30-minute slot) from both being claimed for overlapping time, not just duplicate claims on the same row; verified this can't be raced around even under concurrent claim attempts
- Claiming a slot atomically creates (or matches, by email) the client and creates a real `inquiry`-status session -- no separate approval step, the booking *is* the session
- **Automatic questionnaire assignment** -- link one or more questionnaire templates to a shoot type, and they're attached to the resulting session automatically when someone books
- Client confirmation email (shoot type, full date/time range, venue, calendar links) and a separate photographer notification email (client contact info, pronouns, a direct link to the new session in FinalVault) -- both include a "Add to Google Calendar" link and a `.ics` calendar file attachment (Apple Calendar / Outlook)
- Live status page (`/sessions/signups/:id/status`) -- a dedicated, sidebar-free view built for checking bookings on your phone while away from a desk: day tabs, a claimed/open progress stat, real-time updates via Supabase Realtime with a 30-second fallback refetch if the live connection drops, and color-coded slot cards (claimed vs. open)

### Bug Fixes

- Fixed a crash when selecting a venue address on a signup page: three of the page-editing handlers (address select, timezone change, active/inactive toggle) were replacing the entire page state with just the raw update result, silently dropping the shoot types list and crashing the next render
- Fixed slot times being computed using the browser's own local timezone instead of the venue's configured timezone -- verified against the DST boundary (EDT/EST) and multiple US timezones
- Fixed the "Add to Google Calendar" link and downloaded `.ics` file showing the wrong time (a malformed timestamp format was silently misread as local time instead of UTC by calendar apps)
- Fixed the confirmation email's `.ics` attachment triggering Gmail's inline "Unable to load event" banner -- the calendar file now explicitly declares itself a non-actionable entry (`METHOD:PUBLISH`) instead of leaving Gmail to guess
- Fixed a bytea encoding crash in the confirmation-email code path that only surfaced when a venue address (or other emailed field) contained a comma or semicolon -- the RFC 5545 escaping needed for those characters conflicted with how the text was being converted to bytes
- Fixed the public booking page displaying slots that were already blocked by a *different* shoot type's overlapping claimed slot -- the availability check now applies the same overlap logic as the claim itself, so nothing shown as open can actually fail to book
- Removed a duplicate/stale `claim_signup_slot` function overload left behind by an earlier `CREATE OR REPLACE` that had changed the parameter list -- Postgres created a second overload instead of replacing the first, which could cause "could not choose the best candidate function" errors depending on which parameters a caller passed
- Fixed the slot generator's "X slots created" success message never being visible in practice -- an in-modal action was triggering a full data reload that swapped the entire modal to a loading spinner and back, discarding the generator form's own local state before it could render
- Removed the Google Time Zone API auto-resolve call (billed per request) in favor of a manual timezone dropdown -- venue address/coordinates are still captured for session location data, just without an automatic per-edit API call

### UI Polish

- Signup Pages overview cards redesigned: icon, an Active/Inactive badge, a real progress bar (not just text) for claimed/total slots, and shoot-type/day-count stats
- Public booking page: added a 3-step progress indicator, icon-led shoot type cards, and slot buttons that fill solid on hover
- Live status page: replaced the plain claimed/total text with a stat card and a progress ring, and added a colored left border per slot card so status reads at a glance
- The Sessions page header's primary action now reads "New signup page" while on the Sign-ups tab, instead of the unrelated "New Session"

### Notes
- 21 new Playwright tests added this release, covering the public booking flow (including the exact race-condition scenario the exclusion constraint exists for), photographer-side page/shoot-type/slot management, and the live status page
- Test data cleanup on the live account is still pending from this module's development -- tracked separately, not part of this release

---

## v1.4.5 — July 19, 2026

### New Features

**Client Avatar — Choose from Gallery**
- Setting a client's avatar photo no longer requires uploading a file from your device -- a new "Choose from gallery" option lets you pick straight from any of that client's linked galleries: choose a gallery, then choose an image, then crop as usual
- The selected image becomes a real independent copy, not a live reference to the gallery -- deleting it from the gallery later won't break the client's avatar
- Both the main client page and the Edit Client modal now open the same small menu (Upload photo / Choose from gallery) instead of one being a direct file-picker shortcut and the other having two separate buttons

### Bug Fixes

- Fixed the Client Detail page's linked-galleries list showing "Active" for a gallery that had actually expired (`expires_at` passed) but was still `is_active: true` in the database -- the badge only checked `is_active` and never looked at the expiration date. Now shows a third, more accurate state: Active, Expired (date passed), or Inactive (manually turned off), distinguishing the last two instead of collapsing them together
- Fixed that same expired gallery's cover image failing to load entirely -- the request never told the Worker the gallery was expired (`allow_expired=1`), which it requires to serve a preview for an unavailable gallery
- Fixed the root cause underneath both of the above: `getClientGalleries` never selected `expires_at` in the first place, so even correct front-end logic had no data to check against

### UI Polish

- Desktop sidebar navigation reordered to match the mobile bottom nav (Bookmarked now sits after Sessions, before Account) -- the two had drifted out of sync
- Fixed the mobile "+" create-action button not using the brand purple accent color, unlike its desktop counterpart
- Fixed the Activity page's filter pills (All/Views/Favorites/Downloads/Comments) wrapping onto a second row on narrow phones -- pills now stay on one line, shrinking proportionally by their own content width if needed, with no horizontal scrolling

### Notes

- 5 new Playwright tests added this release: two regression tests for the expired-gallery fix, three covering the new avatar gallery picker

---

## v1.4.4 — July 19, 2026

### New Features

**Client Portal Password Protection**
- Clients can now have an optional password protecting their entire portal, set from the client's page -- gates galleries, contracts, and questionnaires all at once, not just individual galleries
- Escalating lockout after repeated wrong attempts (5 free attempts, then a doubling delay capped at 24 hours) -- makes brute-forcing the portal password impractical without punishing a client who mistypes it a few times
- Manual "Reset lockout" action lets you clear a client's lockout immediately instead of waiting it out
- Regenerating a gallery's password (already possible from Gallery Settings) now also revokes previously-unlocked access to that specific gallery on other devices, without disabling the gallery for anyone else

**Gallery Access Info in the Portal**
- Clients can now see a gallery's password and/or download PIN directly in their portal gallery list, each with its own one-click copy button -- no more asking the photographer for the code
- Gallery links from the portal now open in a new tab, so the portal (with the codes still visible) stays open behind it instead of navigating away

### Bug Fixes

- Fixed the gallery "remembered password" flag resetting every time a gallery link was opened in a new tab -- it now persists the same way the portal already remembers a client's identity
- Fixed a portal password lockout not showing the correct "too many attempts" message on the exact attempt that triggered it -- the message previously only appeared starting on the *next* attempt after the lock had already taken effect

### Security

- Fixed an ownership-check gap in `set_client_portal_password` where a `NULL` caller identity could silently pass the authorization check instead of being rejected
- Fixed `get_client_portal_data`'s lockout response not reflecting the newly-triggered lock state on the same call that caused it (see Bug Fixes above)

### Notes

- Deferred: real per-tag colors and live usage counts for client tags (matching the existing gallery tag system) -- scoped as its own schema change for v1.5.0 rather than folded into this release, since it needs a proper `client_tags` table rather than a UI-only patch
- 15 new or extended Playwright tests added this release, covering the password gate, escalating lockout, photographer-side password management, portal gallery access info, and the persistence/revocation fixes

---

## v1.4.3 — July 18, 2026

### UI Polish

- Primary buttons ("New Gallery", "New Client", "New Session", etc.) now use the app's actual brand purple instead of near-black -- a mismatched `--accent` variable, unrelated to the intentional hardcoded purple already used for Share/Filters & sort
- Fixed cramped mobile layout on the Client Portal link card and Galleries card on a client's page -- both now stack their title/buttons vertically on small screens instead of forcing everything into one row
- Client detail page's mobile header now uses the same breadcrumb component used everywhere else in the app, instead of a separate plain "back" button
- Linked Clients rows in Gallery Settings now show an avatar and email, and link to that client's page, instead of just a bare name

### Bug Fixes

- Fixed a gallery's tag suggestion dropdown showing a tag as still available right after it had already been assigned -- inconsistent, since it depended entirely on whether something else happened to refresh the list afterward

---

## v1.4.2 — July 17, 2026

### New Features

**Unified Filters & Sort**
- Every list page (Galleries, Clients, Sessions) now shares the same "Filters & sort" pattern first built for the Client Portal -- one button, a mobile drill-down sheet, and a desktop panel, instead of each page having its own bespoke filter UI
- Galleries: Status, Event Date, Expiry Date, Tags, and Sort now live in one panel instead of a row of always-visible pills; Event Date/Expiry Date simplified from a full calendar widget to a preset dropdown + custom range, matching the same pattern everywhere else
- New "Small" grid size option (up to 6 galleries per row, down from 4)
- Gallery Sort By and Grid Size selections now persist across sessions instead of resetting on every reload
- Clients: Sort By added (Name, Recently added) -- previously no sort control existed at all
- Sessions: Type and Payment status filters added, plus Sort By (Session Date, Client Name, Recently created)
- Unified page header layout across Galleries/Clients/Sessions -- title, then search + create action(s), then Filters & sort (and view toggles, where applicable) right-aligned below

### Bug Fixes

- Fixed Clients' desktop tag filter only allowing one tag to be selected at a time, while the mobile version already allowed multiple -- both are consistently multi-select now
- Fixed the Filters & sort panel occasionally rendering off-page depending on the surrounding page layout
- Fixed the Filters & sort panel closing itself whenever anything inside it was scrolled, including its own contents
- Fixed clicking a tag in the Tags picker closing the whole Filters & sort panel instead of selecting the tag
- Fixed the Tags picker requiring two separate scroll actions (scroll the panel, then scroll the tag list) to reach the bottom of a long tag list
- Fixed search, Filters & sort, and the create button appearing to "pop in" a moment after a page finished loading instead of being present immediately

### Notes

- Gallery Activity's activity-type filter intentionally stayed as always-visible pill buttons rather than moving to the new Filters & sort button -- with only one filter dimension, the extra click to open a panel added friction without a real benefit. The page title size was still brought in line with the rest of the app.
- Bookmarked was left untouched -- its header already matched the app-wide convention and it has nothing to filter or sort.

---

## v1.4.1 — July 17, 2026

### New Features

**Multi-Client Galleries**
- A gallery can now be linked to more than one client (e.g. both spouses in a wedding), each with full portal access to it
- Manage a gallery's linked clients from Gallery Settings — add or remove clients without affecting the gallery's other links
- Attaching a gallery to a client now shows galleries already linked to a *different* client too, instead of hiding them
- Unlink a gallery from a client directly from the client's page

**Folder Organization**
- Folders can now be moved (with their entire contents) into another folder, or back to the top level, from the folder's own menu

**Attach Gallery**
- Select multiple galleries at once instead of attaching one, saving, and reopening the picker each time
- Search added to the picker for accounts with a large number of galleries

### Bug Fixes

- Fixed folder cover images showing the old image after being replaced, until the browser cache was manually cleared
- Fixed deleting a folder navigating all the way back to the root gallery view instead of staying where you were
- Fixed a gallery's linked client silently getting cleared any time an unrelated setting was saved on that gallery
- Fixed new galleries not generating a download PIN or password when a template defaulted "Require Download PIN" or "Require Password" to on -- the requirement was enabled but no actual PIN/password existed until one was manually generated
- Fixed the in-app "Build" date always showing the current date instead of the date the app was actually last deployed

### Notes

- `galleries.client_id` (the old single-client column) is no longer written to by any part of the app -- `gallery_clients` is now the sole source of truth for gallery-client links. The column is left in place, unused, rather than dropped.
- Known gap: `GalleryDetail.jsx`'s client link still reads the now-stale `gallery.client_id` instead of the new linked-clients list -- scheduled for a follow-up pass.
- Known gap: gallery creation (`GalleryNew.jsx`) still only supports selecting one client at creation time; additional clients are added afterward via Gallery Settings.
- As with the Client Portal work in v1.4.0, the `gallery_folders` and `gallery_clients` schemas (tables, RLS, and the `move_folder_tree` / `get_client_portal_data` functions) were changed directly in the Supabase SQL Editor and aren't yet reflected in any tracked migration file -- same pre-existing gap as the rest of the untracked schema, to be closed by the deferred canonical `schema.sql` task.

---

## v1.4.0 — June 29, 2026

### New Features

**Client Portal**
- Every client now gets a single, durable link showing all their galleries, contracts, and outstanding questionnaires in one place — no more juggling separate links for each gallery, contract, and form
- Generate or regenerate a client's portal link from their Client page — regenerating immediately invalidates the old link
- Galleries linked directly to a client and galleries linked through a session are combined and de-duplicated automatically, grouped by session with a "General" section for anything linked directly
- A "New" badge appears on galleries the client hasn't viewed yet, and clears automatically once they do
- Search, sort (newest/oldest), and filter (event date — including a custom date range — and active/expired) for clients with many galleries
- Expired galleries show grayed out with an "Expired" label rather than disappearing, so clients always see their full history
- Contracts are grouped into "Needs your signature," "Awaiting your photographer," and "Signed" — a client who already signed never sees a misleading prompt to sign again
- Signed contracts have their own detail page showing both signatures and a downloadable PDF, with sensitive audit data (IP addresses) kept out of the client-facing view
- Questionnaires show only while outstanding and disappear immediately once submitted
- The portal shows the studio's logo or photo and name in its own header, on both desktop and mobile
- New "link to existing client" suggestion when reviewing a walk-up submission whose email matches an existing client record, instead of only ever offering to create a new one

### Bug Fixes

**Client Linking**
- Fixed "Create client record" on a session's submissions silently failing to save the link between a submission and its client — every previous use of this feature, going back to its original release, appeared to succeed but never actually persisted; the link is now saved correctly and verified to survive a page reload

### Security

- Added a scoped, authenticated download endpoint for signed contract PDFs so a client can only download their own contracts, never another client's, even with a guessed or shared link
- Added a narrow, read-only endpoint for serving studio logos and profile photos to clients, scoped strictly to those asset types

### Notes

- The Client Portal's filter/sort interface is intentionally separate from the main dashboard's filters for now (no shared component yet) — revisit if a second use case for the same pattern comes up
- A pre-existing, unrelated test (`dashboard search by tag name`) was found to be flaky during this release's testing; it predates this release and was not investigated further

---

## v1.3.10 — June 28, 2026

### New Features

**Client Comments**
- Photographers can now reply to client comments directly from the Activity feed — replies post into the same comment thread the client sees, attributed with the photographer's name

### Bug Fixes

**Client Comments**
- Clients viewing a gallery now only see their own comments and the photographer's replies, instead of seeing every other client's comments on the same gallery

### Security

- Hardened row-level security across several client-facing tables (viewer sessions, comments, favorites, proofing selections) to properly scope access per-gallery and per-viewer instead of relying on broader, less-restrictive policies
- Closed a gap where a database secret key was stored in plaintext in a scheduled job definition — moved to Supabase Vault
- Removed an unused, empty database schema left over from earlier testing
- Added a database-level safeguard so storage tier changes can only be performed by admin accounts, closing a gap where the restriction previously existed only in the interface

---

## v1.3.9 — June 26, 2026

### Bug Fixes

**Navigation & Breadcrumbs**
- Gallery breadcrumbs (Detail, Settings, Activity) now correctly show the full folder path instead of losing it when navigating between pages — derived from the gallery's `folder_id` via a new shared `buildGalleryCrumbs()` helper instead of fragile relayed navigation state
- Breadcrumb trails longer than 5 crumbs now collapse the middle with an ellipsis instead of wrapping and clipping
- Long folder/gallery names in breadcrumbs now show in full more often (widened from 200px to 320px) and reveal the complete name on hover via tooltip if still truncated
- Browser Back/Forward now walks folder navigation one level at a time instead of jumping straight to the dashboard root — folder clicks and breadcrumb clicks now push real history entries
- Mobile gallery back button now returns to the actual previous page/folder (`navigate(-1)`) instead of always returning to the dashboard root
- Fixed page scroll position carrying over between pages on mobile — navigating to a new page (including into a folder) now correctly resets scroll to the top

**Client ↔ Gallery Linking**
- Added "Attach Gallery" button on the Client page, letting a photographer link an existing unlinked gallery directly from Client Detail instead of only from Gallery Settings
- Fixed client avatar initials being nearly unreadable (low-contrast gray-on-gray) in the client picker dropdown — clients now get a distinct, readable color
- Client picker now shows actual uploaded client photos where available, falling back to colored initials otherwise — consistent with the Clients list
- Fixed the gallery picker's selected-item display clipping the gallery title down to a few characters when the event name/date didn't leave it enough room

**Dashboard**
- Fixed folder thumbnail grids only ever showing 3 of 4 possible cover images, leaving the bottom-right cell empty even when a folder had 4 or more galleries

**Infrastructure**
- Fixed the daily activity digest and expiry reminder cron jobs failing silently every run since `pg_net` (the Postgres extension that lets `pg_cron` make HTTP calls to Edge Functions) was not installed on the database — reinstalled `pg_net` and corrected an incorrect API key type on the activity digest job's auth header

---

## v1.3.8 — June 24, 2026

### Bug Fixes
- Fixed high-resolution ZIP downloads failing (503 error) on galleries with a large number of full-resolution images — the download is now streamed image-by-image instead of loading the entire archive into the Worker's memory at once, removing the prior size ceiling
- High-resolution download progress now shows real progress (estimated size downloaded) instead of a static "preparing" message with no movement

### Notes
- A design spec for a fully asynchronous, queue-based ZIP download system has been added to `docs/tier3-async-zip-queue-spec.md` for a future release — intended to add resilience to network interruptions and support arbitrarily large galleries via email notification when a download is ready

---

## v1.3.7 — June 20, 2026

### New Features
- Sessions can now be linked to multiple galleries instead of just one
- A new editable review step appears before creating a client from a walk-up submission, with name and email pre-filled from the submission's structured fields
- Added a copy button next to submitted emails in the Sessions submissions list

### Bug Fixes
- "Create client record" now reliably pulls name and email from the submission's built-in fields instead of guessing from custom question labels
- Removed a hardcoded "Hi {name}," greeting from gallery emails — `{{client_name}}` remains available as a template variable for anyone who wants to include their own greeting
- Fixed a runtime error when selecting an email template after the Insert Template dropdown was converted to use PortalMenu
- Fixed invalid nested-button markup in the submissions list and increased the copy-email button's tap target for mobile

---

## v1.3.6 — June 17, 2026

### Bug Fixes
- A custom-uploaded gallery cover (not part of the gallery's image set) now correctly appears on the Dashboard, in folder thumbnails, and during drag-and-drop — previously it only showed when viewing the gallery directly
- Clicking a variable in Email and Contract templates now inserts it at the actual cursor position instead of always appending to the end
- Markdown formatting (bold, italic, headings, lists) now renders correctly in sent gallery emails instead of showing literal asterisks and hashes
- Sending a gallery email to more than 5 recipients no longer silently fails for recipients past the 5th — emails are now throttled and retried to stay within Resend's rate limit
- The "Insert template" dropdown in the email composer no longer gets clipped by the modal's scroll area

---

## v1.3.5 — June 16, 2026

### Bug Fixes
- Bookmarking an image in a gallery now correctly reflects its bookmarked state after switching sets and back — previously the bookmark icon would silently reset even though the bookmark was saved
- The Bookmarked page now displays the current version of an image, including watermark changes — previously it could serve a stale cached preview that ignored re-watermarking

---

## v1.3.4 — June 16, 2026

### New Features
- Submissions can now be deleted directly from the Session Detail submissions list — previously only possible via direct database access

### Bug Fixes
- Added missing `VITE_GOOGLE_PLACES_KEY` production environment variable to Cloudflare Pages — address autocomplete in Session and Gallery location fields was silently non-functional in production

---

## v1.3.3 — June 16, 2026

### Bug Fixes
- Client Favorites detail panel no longer renders both mobile and desktop versions simultaneously — was causing duplicate UI and likely the root cause of intermittent Playwright flakiness in this area
- Desktop favorites panel now closes correctly on backdrop click

---

## v1.3.2 — June 16, 2026

### Bug Fixes
- Sessions were showing under all clients regardless of link — now correctly filtered by `client_id`
- Gallery linking added to Session Detail — link or unlink a gallery directly from the Overview section
- Contract `{{event_date}}` variable now falls back to session date when no gallery is linked
- Contract `{{photographer_email}}`, `{{photographer_phone}}`, `{{photographer_address}}`, `{{governing_state}}` variables now resolve correctly in the Send Contract preview
- Removed duplicate client row from Session Detail Overview (client already shown in header)

---

## v1.3.1 — June 16, 2026

### New Features

**Studio Logo**
- Upload a studio logo under Account → Profile — accepts PNG, JPG, WebP, and SVG (SVGs are automatically converted to PNG on upload)
- Logo appears in the client gallery gate screen (replacing plain studio name text)
- Logo appears in the questionnaire submission form header
- Logo appears in gallery notification emails and questionnaire emails — falls back to business name text if no logo is set
- New public `/logo/` Worker endpoint serves logo files without authentication

### Bug Fixes
- Submissions search now correctly matches against submitter email and credit handle (previously only searched answer text)
- SubmitForm footer now shows FinalVault logo mark instead of plain text

---

## v1.3.0 — June 16, 2026

### New Features

**Sessions**
- New Sessions section — create and manage photography sessions with full details (name, type, mode, date, time, location, description, internal notes)
- Two session modes: Private (one client, booked session) and Walk-up (open QR form for events)
- Session statuses: Inquiry, Booked, Completed, Delivered, Archived — with Kanban board view (drag-to-update) and List view
- Session type icons — unique icons per session type (Portrait, Convention, Boudoir, Headshot, Sports, and more)
- Session detail page — compact header with scrollable status pills, label/value info rows, financials section
- Financial tracking per session — session fee, retainer, retainer paid toggle, balance due, balance due date, payment status (Unpaid/Partial/Paid)
- Sessions card on Client Detail — shows linked sessions between Galleries and Contracts sections

**Questionnaires**
- Questionnaire template builder in Account → Templates — create, edit, duplicate, and delete questionnaire templates
- Drag-and-drop question reordering within templates
- Question types: short text, long text, multiple choice, single choice, yes/no
- Assign questionnaires to sessions at creation or edit time
- Per-questionnaire send links — sequential workflow, one questionnaire at a time
- Walk-up public submission form at `/submit/:token?q=:questionnaireId`
- Submissions viewer on Session Detail — grouped by questionnaire, paginated, CSV export, "Create client" action from walk-up submissions

**Contracts**
- Contracts now live exclusively under Sessions (removed Send Contract from Client Detail)
- Session variables in contracts: `{{session_name}}`, `{{session_date}}`, `{{session_time}}`, `{{session_location}}`, `{{session_fee}}`, `{{retainer_amount}}`, `{{balance_due}}`, `{{balance_due_date}}`

**Mobile UX**
- New Session and New Client modals now use BottomSheet on mobile (slide-up, swipe-to-close, drag handle) and inline centered dialog on desktop
- Edit Session and Edit Client modals same responsive treatment
- FilterSheet replaces inline filters on Clients and Sessions mobile
- Sessions defaults to list view on mobile, Kanban on desktop
- Mobile header consistency across Galleries, Clients, Sessions (44×44 buttons, SlidersHorizontal filter icon, #111 + button)

**UI Components**
- `KanbanBoard` — reusable Kanban component with drag-to-update, optimistic local state, snap-flicker fix
- `FilterSheet` — reusable mobile filter bottom sheet with single and multi-select support
- `MarkdownToolbar` — toolbar for contract and email template editors
- `PlaceAutocomplete` — venue/place autocomplete for session location
- `ClientPicker` now used in New Session and Edit Session modals (replaces plain select)

### Bug Fixes
- Fixed BottomSheet rendering using createPortal to document.body (escaped overflow:hidden parents)
- Fixed mobile nav z-index (z-30) so backdrop covers it correctly
- Fixed dashboard gallery filter button pop-in
- Fixed Clients page max-width constraint (now matches Sessions full-width layout)
- Fixed tags initial state in New Client modal (was string, now array)

### Tests
- Playwright E2E suite updated for all v1.3.0 changes

---

## v1.2.0 — June 12, 2026

### New Features

**Client CRM**
- New Clients section — create and manage client records with full contact info (name, email, phone, address, city, state, ZIP)
- Client detail page showing all client info, linked galleries, contracts, and notes
- Client list with search, tag filter, avatar initials, pronouns display, phone on desktop
- Client avatars — upload, crop, and zoom a profile photo per client using react-easy-crop
- Pronouns field — dropdown (she/her, he/him, they/them, and more) shown inline next to client name on both list and detail views
- Google Places address autocomplete in both New Client and Edit Client modals
- Tag management — chip+typeahead tag input with autocomplete from existing client tags; create new tags on the fly; backspace to remove

**Contract Management**
- Send contracts to clients directly from Client Detail — searchable template picker, gallery picker, contract preview with edit/preview toggle, and confirm-and-send step
- Contract templates — create, edit, duplicate, and delete templates in Account → Templates with live preview and variable fill
- Contract variables — `{{client_name}}`, `{{client_address}}`, `{{photographer_name}}`, `{{studio_name}}`, `{{photographer_email}}`, `{{photographer_phone}}`, `{{photographer_address}}`, `{{governing_state}}`, `{{gallery_title}}`, `{{event_name}}`, `{{event_date}}`, `{{session_fee}}`, `{{retainer_amount}}`, `{{balance_due}}`, `{{balance_due_date}}`, `{{cancellation_days}}`, `{{today_date}}`, `{{sign_date}}`
- Gallery picker in Send Contract modal — auto-selects when client has one gallery; shows searchable picker when multiple galleries exist; "No specific gallery" option
- Three default contract templates included: General Photography Services Agreement, Print Release, Photo Licensing Agreement — all marked as templates with a disclaimer notice
- Client signing flow — typed digital signature, legally binding under US ESIGN/UETA, SHA-256 body hash, IP/timestamp audit trail, signed PDF stored in R2
- Photographer counter-sign from Contract Detail
- Resend button on Contract Detail for sent/draft contracts

**Account — Business Information**
- New Business Information fields in Account → Profile: business email, business phone, street address, city, state, ZIP, and governing state
- All fields save on blur, consistent with existing profile fields
- Business info auto-fills contract variables when sending contracts

**UI Components**
- `GalleryPicker` — searchable combobox for selecting a gallery, modeled after ClientPicker
- `TemplatePicker` — searchable combobox for selecting a contract template, modeled after ClientPicker
- `SearchSelect` — reusable inline searchable list component
- `TagInput` — chip+typeahead tag input with autocomplete and create-on-the-fly
- `AddressAutocomplete` — shared Google Places address autocomplete component

### Bug Fixes
- Fixed border shorthand conflicts in Clients row (React console warnings)
- Fixed overflow shorthand conflicts in SendContractModal (React console warnings)
- Fixed SendContractModal scroll behavior on mobile
- Fixed mobile footer layout in contract review step
- Fixed tags not saving when TagInput array was passed as string to createClient/updateClient
- Fixed pronouns not saving — added pronouns field to updateClient and createClient in crmApi.js

### Tests
- Added Playwright E2E test suite for all v1.2.0 CRM flows (38 tests): client list, new client modal, client detail, send contract modal, contract detail, account business info

---

## v1.1.6 — June 6, 2026

### New Features

**Dashboard Gallery Sort**
- New sort dropdown on the dashboard — sort by Created, Event Date, Last Updated, or Name
- Sort applies to both galleries and folders in the current view
- Sort available in the mobile filter sheet under "Sort by"

**Dashboard Display Options**
- New display button on desktop — toggle between Default and Large grid sizes
- Grid size control lives in the desktop toolbar; hidden on mobile (full-width already)

**Dashboard Filter Improvements**
- All filters (Status, Event Date, Expiry, Tags) now flatten folder structure and show matching galleries across all folders — same behavior as search
- Mobile filter sheet redesigned with drill-down navigation — each filter opens a clean sub-screen with radio or checkbox selection
- Filters auto-apply on selection (no separate Apply button needed)
- Mobile header buttons are now icon-only with larger 44px tap targets

**Shared Bottom Sheet Component**
- All mobile bottom sheets (Dashboard filters, Gallery action sheet, Notification bell, Activity panel) now use a shared BottomSheet component
- Consistent swipe-down-to-close from the drag handle across every sheet
- Background scroll locked when any sheet is open
- Scroll chaining prevented — background no longer scrolls when touching non-scrollable sheet areas

---

## v1.1.5 — June 5, 2026

### New Features

**Gallery Category Tags**

- Create a tag library per account with custom colors via Account → Tags
- Assign tags to galleries from Gallery Settings → General with typeahead autocomplete and inline tag creation
- Tags persist across galleries — create once, reuse everywhere
- Dashboard search now matches tag names — search "convention" to find all tagged galleries
- New Tags filter pill on the dashboard — multi-select with AND logic (gallery must have all selected tags)
- Tag filter flattens folder structure to show matching galleries across all folders
- Tags filter included in mobile filter sheet

---

## v1.1.4 — June 5, 2026

### Bug Fixes

**Activity Digest**
- Fixed activity digest emails not sending since June 1st
- Root cause: Supabase migrated to new API key format (`sb_publishable_` / `sb_secret_`) which is not a JWT and cannot be used in Edge Function Authorization headers
- Redeployed all three Edge Functions (`send-activity-digest`, `send-gallery-email`, `send-expiry-reminder`) with `--no-verify-jwt` flag
- Updated cron job to use new key format with both `apikey` and `Authorization` headers

**Image Uploads**
- RAW camera files (CR2, CR3, NEF, NRW, ARW, SR2, DNG, RAF, ORF, RW2, PEF, SRW) are now explicitly rejected at upload time
- Custom error modal shows rejected filenames and lists supported formats (JPEG, PNG, TIFF, HEIC)
- Upload zone label updated — RAW removed from supported formats list

**Folder Covers**
- Fixed folder cover upload failing with 403 error — `photographer_id` was missing from folder queries
- Folder cover images upload correctly to `photographers/{id}/folders/{id}/cover.{ext}` path

**Scroll**
- Removed `overscroll-behavior: none` that was unintentionally blocking vertical scroll throughout the app (introduced in v1.1.2)

---

## v1.1.3 — June 4, 2026

### New Features

**Gallery Guide**
- First-time clients see an onboarding modal walking them through the gallery
- Steps are dynamic — only features that are enabled on the gallery appear (downloads, favorites, comments)
- Download step description adjusts based on whether web size, high-res, or both are available
- Guide is dismissed with a single "Go to gallery" button and never shown again (stored in localStorage)
- Photographers can enable or disable the guide per gallery via Settings → Sharing

---

## v1.1.2 — June 4, 2026

### Bug Fixes

**iOS Safari Layout Fix**
- Fixed iOS Safari automatically zooming the page by 6.67% due to automatic text size adjustment
- Root cause: Safari was bumping font size from 15px to 16px and zooming the entire page to compensate (`visualViewport.scale` was 1.0666667 instead of 1.0)
- This caused UI elements (download button, sticky header) to appear cut off on the right edge
- Also caused the page background to visibly shift when swiping in the lightbox
- Fixed with `-webkit-text-size-adjust: 100%` — tells Safari the text size is already correct

---

## v1.1.1 — June 4, 2026

### New Features

**Folder Cover Photos**
- Set a custom cover image for any folder via the ⋮ menu
- Full focal point picker — drag the circle to control how the image crops in the folder card
- Select from images already inside the folder's galleries, or upload a custom image
- Remove custom cover to revert to the automatic 2×2 gallery thumbnail grid

**Web JPEG Generation at Upload Time**
- Web size downloads are now generated client-side at upload time and stored as a separate R2 file
- Downloads serve the pre-generated JPEG directly — zero WASM processing in the worker
- Eliminates 503 errors on large print-quality images (12–20MB+) that previously exceeded worker memory limits
- Old images fall back to the previous WASM path automatically
- Storage meter only counts original file sizes — web and preview files are hidden infrastructure

### Bug Fixes

**Mobile / iOS**
- Fixed horizontal scroll caused by set tabs container being wider than the viewport
- Added `overflow-x: hidden` globally to prevent horizontal drift
- Hero and root container now use `100svh` instead of `100vh`
- Sticky header constrained to `100%` width with `box-sizing: border-box`
- iOS share sheet no longer re-prompts after user cancels download

**Downloads**
- Fixed 503 errors on web size downloads for large images (WASM memory limit exceeded)
- Added WASM cold-start retry — worker retries once on `unreachable` error before failing
- Worker upload handler now accepts `/web/` and `/folders/` key paths

**Client Gallery**
- Comment button in lightbox no longer closes the lightbox before opening comments
- Comment overlay z-index raised above lightbox
- Scrollbar hidden on client gallery

**Photographer Dashboard**
- Swipe down to close mobile action sheet now works correctly

### Infrastructure
- R2 worker serves `web_r2_key` directly for fast zero-processing downloads
- `gallery_folders` table: added `cover_r2_key`, `cover_focus_x`, `cover_focus_y` columns
- `gallery_images` table: added `web_r2_key`, `web_size` columns

---

## v1.1.0 — June 3, 2026

### New Features

**Gallery Folders**
- Organize galleries into folders with unlimited nesting depth
- Drag and drop galleries into folders (desktop)
- Navigate folders with breadcrumb trail showing full path
- Create, rename, and delete folders via ⋮ menu on folder cards
- Delete folder with contents shows warning with subfolder and gallery counts before confirming
- Move gallery to folder via navigable Finder-style picker (no flat list)
- New gallery created inside a folder is automatically assigned to that folder
- Gallery count subtitle shows count for current folder only, not total
- Folder breadcrumb persists when navigating into a gallery and back

**Client Favorites — Photographer View**
- Activity page shows which clients favorited which images
- Client cards display viewer email and favorited image count
- Click a client card to open a detail panel with image thumbnails and timestamps
- Thumbnails open a lightbox with full navigation
- Delete a client's favorites record from the ⋮ menu

**Client Gallery — Lightbox Comments**
- Comment button now available inside the image lightbox
- Comment sheet overlays the lightbox without closing it

### Improvements

**Navigation & Breadcrumbs**
- Gallery detail, settings, and activity pages now show breadcrumb navigation
- Breadcrumb shows full folder path
- Clicking any folder segment navigates back to that exact folder level

**Performance**
- Preview images cached in memory after first load
- In-flight request deduplication prevents redundant R2 requests

**Uploads**
- Removed rate limiting on upload and watermark endpoints
- Large batch uploads no longer hit rate limits

**Mobile Downloads (iOS)**
- Downloads on iOS Safari now use the native Web Share API
- Users can save directly to Photos from the share sheet

**Gallery Cards**
- Image card ⋮ menu always visible on mobile
- Folder cards show creation date

### Bug Fixes
- Fixed drag handle z-index blocking gallery card ⋮ menu click
- Fixed folder deletion blocked by subfolders
- Fixed comment overlay z-index rendering behind lightbox

### Tests
- 473 passing across chromium, firefox, mobile-chrome, mobile-safari
- 5 skipped (intentional)

---

## v1.0.0 — May 31, 2026

Initial release of FinalVault.

**Core Features**
- Photographer dashboard with gallery management
- Gallery creation wizard with set management
- Image upload with client-side watermark application and R2 storage
- Client gallery delivery via share token with name gate and optional password
- Client favorites, comments, and ZIP download with optional PIN
- Web Size (watermarked) and High Res download options
- Gallery settings: status, expiry, password, PIN, download permissions, color themes, grid options
- Watermark management: upload, opacity, position, scale
- Share via email, direct link, and QR code
- Activity feed: views, favorites, comments, downloads per gallery
- Admin panel: user management, storage tiers
- Account: profile, avatar, storage meter
- Full Playwright test suite across 3 browsers + 2 mobile viewports
