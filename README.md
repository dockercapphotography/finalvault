<div align="center">

<img src="public/finalvault_logo.svg" width="64" height="64" alt="FinalVault" />

# FinalVault

**Professional client gallery delivery for photographers.**

Own your delivery experience. No monthly SaaS fees. No compromises.

[Live App](https://final-vault.app) · [Report a Bug](https://github.com/dockercapphotography/finalvault/issues) · [Request a Feature](https://github.com/dockercapphotography/finalvault/issues)

![Tests](https://img.shields.io/badge/tests-853%20passing-22c55e?style=flat-square)
![Cloudflare Pages](https://img.shields.io/badge/deployed-Cloudflare%20Pages-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Supabase](https://img.shields.io/badge/database-Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white)

</div>

---

FinalVault is a self-hosted client gallery platform built for photographers who want full control over how they deliver work — without paying $30–60/month to Pixieset or Shootproof. Upload your edited images, configure access settings, and share a polished, mobile-friendly gallery link with your clients.

Clients get a beautiful, branded gallery experience with no account required. They can browse, favorite, comment, and download their photos. You decide exactly what they can do, for how long, and how it looks.

---

## Features

### For Photographers

- **Gallery management** — create galleries with client name, event details, internal notes, and named photo sets
- **Folder organization** — organize galleries into nested folders with drag-and-drop, breadcrumb navigation, full path tracking, custom folder cover photos, and the ability to move a folder (with its entire contents) into another folder
- **8 color themes** — Light, Dark, Slate, Dusk, Ember, Sage, Blush, Noir — applied per gallery
- **Watermarking** — upload watermark images, configure opacity/position/scale, apply per image, set, or in bulk; change a gallery's watermark (or turn it off) in Gallery Settings and redo existing photos in place
- **Gallery templates** — save your preferred settings, including a No watermark choice, as a reusable template for faster gallery creation
- **Flexible downloads** — three independent download types: gallery display (WebP preview), web-size JPEG (generated at upload time, served directly), and full-resolution original; both web-size and full-resolution ZIP downloads of large galleries (over 25 images or 250MB) process in the background with an email link when ready, from either the client-facing gallery or your own dashboard; a repeated request for the exact same set of photos reuses an already-prepared ZIP instead of rebuilding it
- **Access controls** — gallery password, download PIN, expiry date, active/inactive toggle; view-only sets and photos that clients can see but not download (enforced by the image server); lock a gallery with your account PIN to hide it everywhere in the app until you unlock it
- **Expiry reminders** — automatically email clients before their gallery expires (1, 3, 7, 14, or 30 days warning)
- **Activity feed** — see who viewed, favorited, downloaded, and commented across all galleries
- **Client Favorites** — see exactly which images each client favorited, with timestamps and a lightbox viewer
- **Daily digest emails** — morning summary of client activity, with per-event notification controls
- **Share via email, link, or QR code** — with custom email templates, variable substitution, and your social/payment links in the footer
- **Bookmarks** — save galleries and individual images for quick reference
- **Gallery Guide control** — enable or disable the client onboarding guide per gallery
- **Gallery category tags** — create a per-account tag library with custom colors, assign tags to galleries (including right at creation time), filter and search by tag on the dashboard
- **Dashboard sort & display** — sort galleries by Created, Event Date, Last Updated, or Name (persists across sessions); Small/Default/Large grid sizes (persists across sessions); Status, Event Date, Expiry Date, and Tags filters, all in one unified Filters & sort panel shared across Galleries, Clients, and Sessions
- **Client CRM** — create and manage client records with contact info, avatars (upload a photo or pick straight from one of the client's linked galleries), pronouns, tags, and linked galleries (a gallery can be linked to multiple clients, e.g. both spouses in a wedding, each with full portal access — selectable at gallery creation time, not just after); Google Places address autocomplete; chip+typeahead tag input with autocomplete; search, tag filtering (multi-select), and Sort By (Name, Recently added)
- **Contract management** — send contracts to clients with typed digital signatures (US ESIGN/UETA compliant), SHA-256 body hash, IP/timestamp audit trail, and signed PDF stored in R2; three default templates included (General Photography Services Agreement, Print Release, Photo Licensing Agreement); Session Detail shows who a contract or questionnaire was last sent to, and when; download an unsigned contract as a PDF with blank signature lines; invoice summary and invoice details tags fill in the payment schedule and items
- **Contract templates** — create reusable templates with variable substitution for client info, photographer business info, gallery details, fees, and more
- **Questionnaire templates** — build reusable question sets (short/long text, yes/no, single/multi-choice), optionally require email/name/agreement to a terms checkbox; assign to a session or a Signup Page shoot type; optionally redirect people somewhere after they submit -- your Instagram, a review link, or any custom URL -- with an optional short auto-redirect countdown
- **Business information** — store your business email, phone, address, and governing state in Account → Profile, with the same Google Places address autocomplete used for clients; auto-fills contract variables
- **Client Portal** — generate a single, durable link for each client showing all their galleries, contracts, and outstanding questionnaires in one place; regenerate anytime to revoke an old link; optionally protect the whole portal with a password, with automatic escalating lockout after repeated wrong attempts and a manual reset if a client gets stuck
- **Session Signup Pages** — create a public, shareable booking page per event with its own venue, timezone, and shoot types; clients pick a time and book themselves, which atomically creates the client (or matches an existing one) and a real session, with automatic questionnaire assignment, database-enforced double-booking prevention across overlapping shoot types, and calendar-ready confirmation emails (Google Calendar link + .ics); optional per-shoot-type pricing and deposit shown to clients before they book; a single all-sessions link aggregates every active Signup Page into one shareable URL — it auto-redirects straight through when only one is open, or shows a chooser listing each one's title, venue, and dates when more than one is
- **Live status page** — a dedicated, mobile-friendly view for checking bookings on the go: a "Happening now" card shows the current or next session with a countdown, search and Booked-only filtering, a day-timeline view alongside the list, private per-slot notes, one-tap call/text/email, mark-as-no-show to free up a slot without losing the client record, registering a walk-up client directly against an open slot (creates a real booking identical to a public signup), and rescheduling an existing booking to a different open slot or a custom time (with conflict prevention and an optional updated confirmation email to the client); real push notifications for new claims, contract signatures, and questionnaire responses, each independently configurable, delivered even when the app is closed, with per-device enable/disable; an in-app notification bell alongside gallery activity and pending contracts
- **Custom domains** — point your own domain (e.g. `book.yourstudio.com`) at your client-facing links instead of the default FinalVault domain; guided CNAME setup with registrar-specific instructions, live status checking, and plain-language error messages if DNS isn’t configured correctly yet
- **FinalVault Microsite** — a full one-page website for your studio, live at your custom domain; Hero, About, Gallery, Pricing, Testimonials, and Contact sections, each with multiple layout variants; seven built-in color themes plus a custom accent color picker; live preview while you edit, on desktop and mobile; social share previews so your link looks right the moment someone shares it; an optional custom favicon shown in the browser tab on your custom domain; structured pricing with categories, shared "what's included" lists, a Most popular badge, and per-package Book buttons linked to your signup pages; and drag-to-reorder for hand-picked gallery and hero photos
- **Invoicing** — itemized invoices from your own catalog with tax, discount and notes; payment schedules (retainer + balance or any split) and a payment log; reusable invoice templates; email invoices and reminders with a PDF attached and a Pay button to your Venmo/PayPal/Cash App/Ko-fi (or Zelle details); PDF download with a light-background logo option; bookings create a draft invoice automatically; contract variables for invoice totals and due dates
- **Financials** — collected this year, outstanding, overdue and drafts at a glance, every invoice in one filterable list, and a CSV export of payments for any date range
- **Customizable phone menu** — pick the 4 pages on the bottom bar; everything else is under More
- **Pose Library** — keep your pose reference photos in one place with folders, grouped tags, names and descriptions; optional AI suggestions for tags, names and descriptions (premium) that are only applied when you accept them; rotate images; long-press selection on phones; a home page of folder cards; lock a folder behind a Pose PIN (set, change or remove it in Account) so its poses stay out of the library, shot lists and the image server until you unlock, with a Forgot PIN email link; Tidy up finds tags that mean the same thing and merges them, and a new tag that looks like one you already have asks first; select several poses and delete them together (a pose on a shot list is kept)
- **Shot Lists** — plan each session's poses in sections with notes, from the library or the New Session wizard; share a link where clients favorite poses, chat about them, and suggest their own photos for your approval; optional access code and per-list settings; email the list with your own templates, reply emails to clients, bell and push notifications, and a shoot-day PDF with tick boxes; poses from a locked folder can go on a list too, which turns its access code on for good and keeps the code and link behind your Pose PIN on the session card
- **Messages** — one inbox for every conversation with your clients: chat from the Client Portal and from a card on each session, live updates, bell and push notifications, a reply email after you go quiet, hide messages and lock a chat, with shot list and gallery comments in the same place; clients can also message you from the portal without a session, with a per-client switch
- **Sessions: Current and Past** — Current keeps live work, including anything overdue; Past holds archived and old delivered sessions, grouped by year with older years folded; search looks at both; send a session to Past from its menu; sessions past their date and not delivered show how many days ago, with a chip to filter to them
- **Client reviews** — request a review from any private session by email or a shareable link; clients write it on a branded page and can pick a photo from their session's galleries; approve, edit, or reject from the session or the Website editor, and approved reviews join your website's Testimonials; reusable Review Request Templates with variables and a default (three included); bell, push, and email alerts, with the email switchable off

### For Clients

- **No account required** — clients enter their email at the gallery gate, that's it
- **Gallery Guide** — first-time visitors see a short onboarding modal explaining how to download, favorite, and comment; steps adjust dynamically based on what's enabled
- **Set tabs** — galleries organized into named sections (Previews, Finals, etc.)
- **Full-screen lightbox** — pinch-to-zoom, double-tap, swipe navigation, body scroll lock
- **Favorites** — heart individual images, view just your favorites and download them; your photographer can see your picks
- **Phone-friendly** — on phones, a bottom bar for sets, favorites and downloads
- **Comments** — leave notes on specific images, including from inside the lightbox; the photographer can reply, and each client only sees their own comments and the photographer's replies; a Comments tab keeps the whole conversation in one place
- **Downloads** — web-size JPEG or full-resolution original, individual or full-gallery ZIP; large web-size or full-resolution ZIPs are prepared in the background with an email link when ready
- **Client Portal** — a single link showing all of your galleries (grouped by session, with search/sort/filter once you have several), contracts awaiting or already signed with downloadable PDFs, and any outstanding questionnaires, with your submitted answers to read again; password- or PIN-protected galleries show their access code directly in the portal with one-click copy, and open in a new tab so the code stays visible while you browse
- **iOS native downloads** — save directly to Photos via the system share sheet
- **Right-click and drag protection** on preview images
- **Invoices in the portal** — see what's due and what's paid, pay through your photographer's payment link, and download a PDF of any invoice
- **Shot lists** — open your session's shot list from a link or your Client Portal, favorite the poses you love, chat with your photographer about any of them, and send photos of your own ideas
- **Messages** — chat with your photographer about a session, or send a general message, from your Client Portal, and get an email when they reply
- **Leave a review** — from your photographer's link, write a few words on a simple branded page, optionally pick a favorite photo from your session, and choose whether it can appear on their website
- **Mobile PWA** — installable as a home screen app on iOS and Android

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Tailwind CSS v4 |
| Build | Vite 7 |
| Auth & Database | Supabase (PostgreSQL + Auth + Edge Functions) |
| Image Storage | Cloudflare R2 |
| Image Processing | `@cf-wasm/photon` (worker-side) + Canvas API (client-side) |
| Deployment | Cloudflare Pages |
| Custom domains | Cloudflare for SaaS + Workers (fallback-origin bridge) |
| Email | Resend |
| Scheduling | pg_cron (daily digest + expiry reminders) |
| Testing | Playwright (853 end-to-end tests) |
| Icons | Lucide React |

---

## Self-Hosting

FinalVault is designed to run on free or near-free infrastructure. The full stack costs ~$0/month at modest usage:

| Service | Free Tier |
|---------|-----------|
| Cloudflare Pages | Unlimited deployments |
| Cloudflare R2 | 10 GB storage, 1M Class A ops |
| Supabase | 500 MB database, 2 GB file storage |
| Resend | 3,000 emails/month |

### Prerequisites

- Node.js 18+
- Supabase project
- Cloudflare account (R2 + Pages + Workers)
- Resend account

### Setup

**1. Clone and install**
```bash
git clone https://github.com/dockercapphotography/finalvault.git
cd finalvault
npm install
```

**2. Environment variables**

Copy `.env.example` to `.env` and fill in your values:
```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_anon_key
VITE_R2_WORKER_URL=https://your-worker.workers.dev
```

**3. Database**

Run the SQL migrations in order via the Supabase SQL editor:
```
sql/001_photographers.sql
sql/002_galleries.sql
...
sql/020_gallery_tags.sql
```

**4. Deploy the R2 Worker**
```bash
cd r2-worker
npx wrangler deploy
```

Set the following Worker secrets via the Cloudflare dashboard or Wrangler:
```
SUPABASE_URL
SUPABASE_SERVICE_KEY
JWT_SECRET
```

**5. Deploy Edge Functions**
```bash
supabase functions deploy send-gallery-email
supabase functions deploy send-activity-digest
supabase functions deploy send-expiry-reminder
```

Set Edge Function secrets:
```
RESEND_API_KEY
R2_WORKER_URL
```

**6. (Optional) Custom domains feature**

Requires Cloudflare for SaaS enabled on your zone, plus a small proxy Worker -- Cloudflare Pages doesn't accept traffic routed through Cloudflare for SaaS's fallback-origin mechanism directly, so this Worker bridges the two:
```bash
cd saas-proxy-worker
npx wrangler deploy
```

Then configure the Worker as your Cloudflare for SaaS Fallback Origin (via an originless DNS record + a zone-wide Worker Route), and set these secrets on the `manage-custom-domain` Edge Function:
```
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ZONE_ID
```

**7. Run locally**
```bash
npm run dev
```

**8. Deploy frontend**

Connect the repo to Cloudflare Pages. It deploys automatically on push to `main`.

---

## Running Tests

```bash
npx playwright install
npx playwright test
```

About 850 end-to-end tests covering auth, client gallery access, photographer workflows, gallery guide, category tags, dashboard sort/filter, uploads, the microsite editor and public preview, invoicing, the Pose Library, shot lists, and admin.

---

## Database Schema

| Table | Purpose |
|-------|---------|
| `photographers` | Profiles, branding, social/payment links |
| `galleries` | Core gallery entity — settings, access, theme, share token |
| `gallery_folders` | Nested folder organization for galleries |
| `gallery_sets` | Named sets within a gallery |
| `gallery_images` | Images with R2 keys, set assignment, watermark reference |
| `gallery_viewers` | Client session tracking (no account required) |
| `gallery_favorites` | Client favorites per image |
| `gallery_comments` | Comments on images |
| `gallery_selections` | Client proofing — submitted image selections |
| `gallery_activity_log` | Audit trail: views, downloads, favorites, comments |
| `gallery_templates` | Reusable gallery creation templates |
| `watermarks` | Watermark images with opacity, position, and scale |
| `email_templates` | Reusable email templates with variable substitution |
| `notification_preferences` | Per-photographer digest notification toggles |
| `storage_tiers` | Storage plan definitions |
| `gallery_tags` | Per-photographer tag library with custom colors |
| `gallery_tag_assignments` | Many-to-many tag assignments to galleries |
| `photographer_domains` | Custom domain configuration and Cloudflare verification status |
| `microsites` | One-page studio website content, theme, and section settings |
| `invoices` | Invoices (draft/sent/void), per-photographer numbering, client snapshot |
| `invoice_line_items` | Invoice lines: quantity, unit price, taxable |
| `invoice_payment_schedule` | Installments with due dates |
| `invoice_payments` | Payments logged against an invoice |
| `invoice_catalog_items` | Per-photographer catalog of standard items and prices |
| `invoice_templates` | Reusable invoice templates (+ `invoice_template_items`, `invoice_template_schedule`) |
| `invoice_email_templates` | Invoice and payment reminder email templates |
| `invoice_email_log` | Every invoice email sent |
| `pose_library_images` | Pose reference photos: name, description, tags, suggested tags |
| `pose_folders` | Pose folders (+ `pose_folder_items`) |
| `pose_tag_groups` | Tag groups for the pose tag list (+ `pose_tag_vocabulary`) |
| `session_shot_lists` | One shot list per session, with its link and settings |
| `shot_list_sections` | Sections within a shot list |
| `shot_list_items` | Poses on a shot list (from the library or client photos) |
| `shot_list_viewers` | Clients who joined a shot list |
| `shot_list_favorites` | Client favorites on shot list poses |
| `shot_list_comments` | Comments on a pose or the whole list |
| `shot_list_activity` | Shot list activity batched for notifications |
| `shot_list_email_templates` | Shot list email templates (+ `shot_list_email_log`) |
| `ai_usage_log` | AI suggestion usage, for the Admin bill |

All tables use Row Level Security (RLS). Photographers access only their own data. Clients access galleries via share token through anon RLS policies.

---

## Project Structure

```
finalvault/
├── public/                      # Static assets, PWA manifest, brand icons
├── r2-worker/src/               # Cloudflare Worker — image serving, downloads, uploads
│   ├── handlers/                # upload, preview, download, zip, watermark
│   ├── middleware/              # JWT auth, share token validation
│   └── utils/                  # Image processing (resize, watermark, encode)
├── functions/                    # Cloudflare Pages Function — server-side SEO meta tag injection
├── supabase/functions/          # Edge Functions — email delivery, digest, expiry reminders
├── sql/                         # Incremental database migrations (001–019)
└── src/
    ├── routes/                  # Page components
    ├── components/              # UI components (galleries, images, watermarks, layout)
    │   ├── client/              # Client-facing components (GalleryGuide, etc.)
    │   └── layout/              # Shared layout components (BottomSheet, PageWrapper, NotificationBell)
    ├── hooks/                   # useImageUpload, usePreviewUrls, usePageDrop
    └── utils/                   # API helpers, themes, image processing, R2 communication
```

---

## License

Copyright © 2025–2026 Docker Cap Photography. All rights reserved.

This software is proprietary and confidential. No part of this project may be reproduced, distributed, modified, or used in any form without express written permission.
