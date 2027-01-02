import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import Header from './Header.jsx'
import Sidebar from './Sidebar.jsx'
import { useAppHeight, APP_HEIGHT } from '../../hooks/useAppHeight.js'

const VERSION = '1.7.3'
// __BUILD_DATE__ is injected by Vite's `define` at build time (see
// vite.config.js) -- NOT computed here. Computing it here with `new
// Date()` would run in the browser at page-load time, so it would show
// "today" every time someone loads the page rather than the actual date
// this bundle was built/deployed.
const BUILD_DATE = new Date(__BUILD_DATE__).toLocaleDateString('en-US', {
  year: 'numeric', month: '2-digit', day: '2-digit'
})

export default function PageWrapper({ session, children, fill = false }) {
  useAppHeight()
  const [showChangelog, setShowChangelog] = useState(false)
  const [notesCopied, setNotesCopied] = useState(false)
  const notesRef = useRef(null)

  // Plain text of the newest version's notes, for pasting into Discord,
  // Instagram or a text. Built from what is on screen, so it can never
  // drift from What's New. Dashes for bullets read fine in all of them.
  async function copyNotes() {
    const section = notesRef.current && notesRef.current.firstElementChild
    if (!section) return
    const lines = []
    const title = section.querySelector('p')
    if (title) lines.push('FinalVault ' + title.textContent.trim().replace(/\s+\u2014\s+/, ' (') + ')', '')
    section.querySelectorAll(':scope > div > div').forEach(group => {
      const label = group.querySelector('p')
      if (label) lines.push(label.textContent.trim())
      group.querySelectorAll('li').forEach(li => {
        lines.push('- ' + li.textContent.replace(/^\s*\u00b7\s*/, '').trim())
      })
      lines.push('')
    })
    const text = lines.join('\n').trim()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setNotesCopied(true)
    setTimeout(() => setNotesCopied(false), 2000)
  }
  const mainRef = useRef(null)
  const location = useLocation()

  // Reset scroll position on every route change. The scrollable element
  // here is <main> (overflow-auto), not window -- client-side navigation
  // otherwise leaves the new page scrolled to wherever the previous page
  // was left, since there's no full page load to reset it naturally.
  useEffect(() => {
    // Reset every plausible scroll owner. Which element actually scrolls
    // varies by browser/viewport -- desktop browsers typically scroll
    // <main> (overflow-auto) as intended, but mobile browsers (especially
    // iOS Safari) commonly scroll the document/viewport itself instead,
    // particularly with a fixed-position element on screen (the bottom
    // nav bar). Resetting all three is cheap and covers every case.
    mainRef.current?.scrollTo(0, 0)
    window.scrollTo(0, 0)
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  }, [location.key])

  return (
    <div className="flex" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Header session={session} />
        <main ref={mainRef} className={`flex-1 min-h-0 p-4 md:p-6 pb-20 md:pb-6 ${fill ? 'overflow-hidden flex flex-col' : 'overflow-auto'}`}>
          <div className={`max-w-7xl w-full ${fill ? 'flex-1 min-h-0' : ''}`}>
            {children}
          </div>
        </main>

        {/* Desktop-only footer */}
        <footer data-testid="app-footer" className="hidden md:flex items-center justify-between px-6 py-3"
          style={{
            borderTop: '1px solid var(--border)',
            background: 'var(--bg)',
          }}>
          <div className="flex items-center gap-1.5">
            <img src="/finalvault_logo.svg" alt="FinalVault" width="14" height="14" style={{ opacity: 0.4 }} />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              © {new Date().getFullYear()} Docker Cap Photography
            </span>
          </div>
          <div className="flex items-center gap-4">
            <a href="/privacy" className="text-xs" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
              Privacy Policy
            </a>
            <a href="/terms" className="text-xs" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
              Terms of Service
            </a>
            <button
              onClick={() => setShowChangelog(true)}
              className="text-xs"
              style={{ color: 'var(--text-muted)', opacity: 0.6, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              onMouseEnter={e => e.currentTarget.style.opacity = '1'}
              onMouseLeave={e => e.currentTarget.style.opacity = '0.6'}>
              v{VERSION} · Build: {BUILD_DATE}
            </button>
          </div>
        </footer>
      </div>

      {/* Changelog modal */}
      {showChangelog && (
        <>
          <div
            className="fixed inset-0 z-50"
            style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(2px)' }}
            onClick={() => setShowChangelog(false)}
          />
          <div
            className="fixed left-1/2 top-1/2 z-50 w-full"
            style={{
              transform: 'translate(-50%, -50%)',
              maxWidth: 640,
              maxHeight: '80vh',
              padding: '0 16px',
            }}>
            <div
              className="rounded-2xl shadow-xl overflow-hidden flex flex-col"
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', maxHeight: '80vh' }}>
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
                <div>
                  <h2 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>What's New</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>v{VERSION}</p>
                </div>
                <div className="flex items-center gap-2">
                <button
                  onClick={copyNotes}
                  aria-label="Copy patch notes"
                  data-testid="whats-new-copy"
                  className="h-7 px-2.5 rounded-lg text-xs font-medium"
                  style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                  {notesCopied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => setShowChangelog(false)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center"
                  style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 16 }}>
                  ✕
                </button>
                </div>
              </div>
              {/* Scrollable content */}
              <div ref={notesRef} className="overflow-y-auto px-6 py-4 space-y-5 text-sm" style={{ color: 'var(--text)' }}>
                <Section title="v1.7.3 — December 30, 2026">
                  <Group label="Messages">
                    <Item>Gallery comments are now a chat: clients get a Comments tab and a chat on each photo, and you read and reply in Messages or Activity</Item>
                    <Item>Clients can message you from their Client Portal even without a session, in a General conversation, with an on/off switch per client</Item>
                    <Item>Comment push notifications arrive in one batch after a quiet 5 minutes</Item>
                    <Item>You can change how long to wait before the reply email goes out</Item>
                  </Group>
                  <Group label="Galleries">
                    <Item>Lock a gallery with your PIN: it is hidden everywhere in the app until you unlock it, and clients with the link and code are unaffected</Item>
                    <Item>Gallery templates can be set to No watermark</Item>
                  </Group>
                  <Group label="Contracts and questionnaires">
                    <Item>Download an unsigned contract as a PDF, with blank signature lines</Item>
                    <Item>New contract tags for an invoice summary and invoice details</Item>
                    <Item>Pick questionnaires for a session from a simple picker, and add one right from the Session page</Item>
                    <Item>Clients see their submitted questionnaires in the portal and can view their answers</Item>
                  </Group>
                  <Group label="Pose Library">
                    <Item>Select several poses and delete them in one go</Item>
                  </Group>
                  <Group label="Admin">
                    <Item>Storage check can now delete leftover files</Item>
                    <Item>Accounts that never confirmed their email are cleaned up automatically</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>A faster galleries list and quicker gallery deletes</Item>
                    <Item>Security and reliability improvements throughout</Item>
                  </Group>
                  <Group label="Fixes">
                    <Item>The Admin switch for making another account an admin works again</Item>
                  </Group>
                </Section>
                <Section title="v1.7.2 — December 29, 2026">
                  <Group label="Messages">
                    <Item>A new Messages inbox for every conversation with your clients, with an unread badge and a Source filter</Item>
                    <Item>Chat with a client from their Client Portal, and from a Messages card on each session, with a chat on/off switch</Item>
                    <Item>New messages arrive live, in the bell and as push notifications</Item>
                    <Item>Clients get one email after you reply and go quiet, with a link back to the chat</Item>
                    <Item>Hide a message, or lock a chat when the conversation is over</Item>
                    <Item>Shot list comments show up in the same inbox</Item>
                  </Group>
                  <Group label="Client Portal">
                    <Item>A fresh Client Portal with your logo, a Home page and a bottom bar on phones</Item>
                    <Item>Each session gathers its galleries, invoices, contracts, questionnaires, shot list and messages in one place</Item>
                    <Item>Add a dark logo on your Profile and the Client Portal uses it in dark theme</Item>
                  </Group>
                  <Group label="Pose Library and Sessions">
                    <Item>The Pose Library opens on folder cards, and a folder can be locked with a PIN</Item>
                    <Item>Tidy up your tags, with suggestions when a new tag looks like one you have</Item>
                    <Item>Switch Sessions between Current and Past</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>Chat shows who wrote the last message and the client's photo</Item>
                    <Item>Security and reliability improvements throughout</Item>
                  </Group>
                </Section>
                <Section title="v1.7.1 — December 26, 2026">
                  <Group label="Pose Library">
                    <Item>The Pose Library opens on folder cards with cover photos; open a folder to see its poses and tags</Item>
                    <Item>Lock a folder with a 6-digit PIN: its poses are hidden everywhere until you enter the PIN, and they lock again after 10 minutes. Forgot your PIN? We email a reset link. Change or remove it in Account</Item>
                    <Item>Pick folders the way you pick tags, with a Create folder option right in the field</Item>
                    <Item>Tidy up your tags: find near-duplicates, merge them, move strays out of Other and delete tags you never used</Item>
                    <Item>Typing a tag that looks like one you already have asks if you meant that one</Item>
                    <Item>New tags the AI suggests now go into one of your own groups, shown on the suggestion</Item>
                  </Group>
                  <Group label="Shot Lists">
                    <Item>A shot list with locked poses always needs an access code; the link and code stay behind your PIN, and clients still see the poses</Item>
                  </Group>
                  <Group label="Sessions">
                    <Item>Sessions has Current and Past views: archived and long-delivered sessions move to Past, grouped by year, and search looks in both</Item>
                    <Item>Sessions long past their date and not delivered get a days-ago tag and a chip to find them</Item>
                  </Group>
                  <Group label="Fixes">
                    <Item>Replacing a photo also replaces its web-size download</Item>
                    <Item>Deleting a gallery or a folder now removes its photo files too</Item>
                  </Group>
                </Section>
                <Section title="v1.7.0 — December 20, 2026">
                  <Group label="Pose Library">
                    <Item>A new Pose Library for your reference photos, with folders, tags, names and descriptions</Item>
                    <Item>Suggest tags, a name and a description for a pose with AI (premium), and keep only what you accept</Item>
                    <Item>Organize your tag list into groups, and rename, merge or delete tags across every pose</Item>
                    <Item>Rotate a pose image that came in sideways</Item>
                  </Group>
                  <Group label="Shot Lists">
                    <Item>Plan a session's poses on its own Shot List, in sections, with a note on each pose</Item>
                    <Item>Add a shot list right from the New Session wizard</Item>
                    <Item>Share a link: clients favorite poses, comment, and send photos of ideas for you to approve</Item>
                    <Item>Chat with clients about a pose or the whole list, live</Item>
                    <Item>Optional access code, and turn favorites, comments or uploads on and off per list</Item>
                    <Item>Email the list to clients with your own templates; they get an email when you reply</Item>
                    <Item>Shot list activity in the bell and push notifications</Item>
                    <Item>Clients find their shot lists in the Client Portal</Item>
                    <Item>Download a shoot-day PDF with a box to tick off each pose, or just the favorites</Item>
                  </Group>
                  <Group label="Galleries">
                    <Item>Change a gallery's watermark in Gallery Settings, or choose No watermark, and redo the photos already in it right there</Item>
                    <Item>Make a set or a single photo view only: clients can still view, favorite and comment, but not download it</Item>
                    <Item>On phones, client galleries have a bottom bar for sets, favorites and downloads</Item>
                    <Item>Clients can view just their favorites, and download them, on phones and computers</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>Try the redesigned Session page with the New UI switch in the header, and tell us what you think</Item>
                    <Item>Menus stay on screen, and pickers slide up from the bottom on phones</Item>
                    <Item>Security and reliability improvements throughout</Item>
                  </Group>
                  <Group label="Fixes">
                    <Item>Photos load again after coming back to FinalVault, without a refresh</Item>
                    <Item>Deleting a photo also clears it from favorites and covers</Item>
                    <Item>Re-watermarking a photo now updates the web-size download too</Item>
                    <Item>Deleting a favorites list asks first without running off the screen</Item>
                  </Group>
                </Section>
                <Section title="v1.6.1 — November 13, 2026">
                  <Group label="Fixes">
                    <Item>Contracts now show their formatting (headings, bold, italic, lists) when you review them before sending, on the contract page, on your client's signing page, and in the signed PDF</Item>
                    <Item>Security improvements</Item>
                  </Group>
                </Section>
                <Section title="v1.6.0 — November 1, 2026">
                  <Group label="Invoicing">
                    <Item>Real invoices: itemized lines from your own catalog, tax, discount, notes, and a payment platform per invoice</Item>
                    <Item>Payment schedules (retainer + balance, or any split) and a payment log; an invoice locks once it's paid toward</Item>
                    <Item>Invoice templates you can apply in one click, also from the New Session wizard</Item>
                    <Item>Email invoices and payment reminders with your own templates, a PDF attached, and a Pay button to Venmo, PayPal and more</Item>
                    <Item>Download any invoice as a PDF, with your logo (a version for light backgrounds can be set in Account → Invoicing)</Item>
                    <Item>Bookings now create a draft invoice from the shoot type's price or invoice template</Item>
                    <Item>Contract templates can fill in invoice totals, retainer, balance and due dates</Item>
                  </Group>
                  <Group label="Financials">
                    <Item>A new Financials page: collected this year, outstanding, overdue and drafts, with every invoice in one list</Item>
                    <Item>Export your payments as a spreadsheet for any date range</Item>
                  </Group>
                  <Group label="Client Portal">
                    <Item>Clients see their invoices, what's due, a Pay button, and a PDF download</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>Pick which 4 pages sit on the phone menu bar; everything else is under More</Item>
                    <Item>Contract templates gain session start and end time variables</Item>
                    <Item>Inserting a variable no longer scrolls the template editor away</Item>
                    <Item>Security and reliability improvements throughout</Item>
                  </Group>
                </Section>
                <Section title="v1.5.17 — October 10, 2026">
                  <Group label="Client Reviews">
                    <Item>Request a review from any private session, by email or with a link you send yourself</Item>
                    <Item>Clients write it on a page branded like your booking pages, and can pick a photo from their session</Item>
                    <Item>Approve, edit, or reject reviews right on the session or in the Website editor -- approved reviews join your Testimonials</Item>
                    <Item>Suggest a photo, edit or cancel a request, and see every review from a client on their page</Item>
                    <Item>Review Request Templates in Account → Templates, with three ready to use</Item>
                  </Group>
                  <Group label="Notifications">
                    <Item>The notification bell now updates live, without refreshing the page</Item>
                    <Item>New review alerts in the bell, push, and email, with a switch to turn the email off</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>Insert variable now goes where your cursor is, including Subject lines</Item>
                    <Item>The Website editor's testimonials table is easier to read</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed the Website editor opening with unsaved changes for accounts with older pricing packages</Item>
                  </Group>
                </Section>
                <Section title="v1.5.16 — September 28, 2026">
                  <Group label="Website Pricing">
                    <Item>Group packages into categories like "Weddings", each with a shared list of what every package includes</Item>
                    <Item>New Price label and Price note fields ("Starting at", "+$30 per person"), plus a bullet list of what's included</Item>
                    <Item>Mark a package as Most popular from its ⋮ menu</Item>
                    <Item>Add a Book button to any package, linking to a signup page or all your active sessions</Item>
                    <Item>Drag to reorder packages, and duplicate them from the ⋮ menu</Item>
                  </Group>
                  <Group label="Website Photos">
                    <Item>Drag to reorder hand-picked Gallery photos and Hero slideshow and mosaic images</Item>
                    <Item>Hand-picked Gallery photos now adjust their focus point right on the same tiles</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed Download All failing on large galleries, so clients never received their photos</Item>
                    <Item>Large-gallery downloads now show up in your activity feed and notifications</Item>
                    <Item>Fixed expired ZIP downloads still showing as Ready in the Zip Job Monitor</Item>
                    <Item>Fixed long pricing content running off screen, especially on mobile</Item>
                  </Group>
                </Section>
                <Section title="v1.5.15 — September 28, 2026">
                  <Group label="Location field">
                    <Item>Rebuilt on Google's current Places component, styled to match the app -- fixes broken icons and unreadable suggestions on some phones</Item>
                    <Item>Selecting a street address now saves the full address (street, city, state) instead of just the street line</Item>
                  </Group>
                  <Group label="Mobile">
                    <Item>The gallery email composer's "Insert template" now uses the same searchable picker as Send Contract</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed the gallery access page's email field not offering your browser's saved-email autofill</Item>
                    <Item>Fixed the Start/End time dropdown being clipped inside the New and Edit Session modals</Item>
                  </Group>
                </Section>
                <Section title="v1.5.14 — September 9, 2026">
                  <Group label="Templates">
                    <Item>Editing any template (Email, Contract, Gallery, or Questionnaire) now opens in a centered popup instead of swapping the page in place</Item>
                    <Item>Email templates can now be duplicated, matching Contract and Gallery templates</Item>
                    <Item>Questionnaire template editing now saves everything together in one step; Cancel discards the whole draft, nothing partially saves</Item>
                  </Group>
                  <Group label="Questionnaire Submission Page">
                    <Item>Redesigned to match your booking pages -- shows your studio's real logo, accent color, and theme instead of generic default styling</Item>
                    <Item>Add a cover photo to any questionnaire template, with a focal point picker; falls back to a themed illustrated pattern when none is set</Item>
                    <Item>Shows the session type as a small label above the title</Item>
                  </Group>
                  <Group label="Mobile">
                    <Item>Both gallery lightboxes (your own galleries and your microsite) now support swipe gestures -- touch swipe and two-finger trackpad swipe</Item>
                    <Item>Renaming an image, folder, or gallery set now opens a centered popup instead of editing inline</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed the public inquiry-booking calendar allowing selection of dates that have already passed</Item>
                    <Item>Fixed a background database-request loop that could occur while the Templates page was open</Item>
                    <Item>Fixed ghost menu icons overlapping the bottom navigation bar on the Bookmarked page on mobile</Item>
                    <Item>Fixed background scrolling behind open modals on iOS Safari</Item>
                    <Item>Fixed the Move/Download picker popups sometimes rendering confined to a single image card instead of centered on screen</Item>
                  </Group>
                </Section>
                <Section title="v1.5.13 — September 7, 2026">
                  <Group label="Booking Confirmations">
                    <Item>New confirmation email + calendar attachment sent when a session moves from Inquiry to Booked</Item>
                  </Group>
                  <Group label="Notifications">
                    <Item>Push notifications now cover new inquiries, client favorites, comments, and downloads, each configurable separately</Item>
                    <Item>Favorite and download push notifications batch into one per browsing session instead of one per click</Item>
                    <Item>New Bell Notifications settings section, independent from push and the daily digest</Item>
                    <Item>All three notification sections now have a master on/off switch</Item>
                  </Group>
                  <Group label="Premium Features">
                    <Item>Custom Domain and Microsite are now gated by storage tier -- existing configuration and client-facing links are preserved if access is later removed</Item>
                  </Group>
                  <Group label="UI Polish">
                    <Item>Sidebar, header, and footer now stay fixed on screen -- only the main content area scrolls</Item>
                    <Item>Every page now shows its own specific title in the browser tab</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed a stale email domain on booking confirmation emails</Item>
                    <Item>Fixed a gap where re-enabling a bell notification could flood it with backlog activity</Item>
                  </Group>
                </Section>
                <Section title="v1.5.12 — September 3, 2026">
                  <Group label="Sign-ups">
                    <Item>Signup pages can now be hidden (removed from the default list without deleting) or permanently deleted, both from a ⋮ menu on each card, with a confirmation that shows exactly what's affected</Item>
                    <Item>Recurring slot generation now supports picking specific days of the week within a date range, instead of generating a slot for every single day</Item>
                    <Item>New inquiry-based signup page type -- clients pick a date and a preferred time within photographer-defined availability windows instead of a fixed slot grid; submissions land directly as sessions in the Inquiry column</Item>
                    <Item>Inquiry pages support a configurable buffer between bookings and an optional daily submission cap, both enforced server-side</Item>
                  </Group>
                  <Group label="Microsite Testimonials">
                    <Item>Redesigned the testimonials list as a paginated, drag-to-reorder table</Item>
                    <Item>Testimonials can now have a photo uploaded directly, alongside the existing "choose from gallery" option</Item>
                  </Group>
                  <Group label="Image Uploads">
                    <Item>Studio logo, dark logo, about photo, and testimonial photos are now resized and converted to WebP client-side before upload, reducing file size with no visible quality loss</Item>
                  </Group>
                  <Group label="Emails">
                    <Item>Inquiry submissions now send a client confirmation and a photographer notification email, styled to match existing booking emails</Item>
                    <Item>Booking confirmation, reschedule, and inquiry emails now include the same social/payment icon row already used in gallery-delivery emails</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed the all-sessions aggregate booking link showing "No upcoming times open" for inquiry-based pages</Item>
                    <Item>Fixed the delete-confirmation dialog always showing generic wording for inquiry pages instead of a real affected-session count</Item>
                    <Item>Fixed deleting a testimonial not cleaning up its uploaded photo from storage when it was uploaded directly rather than chosen from a gallery</Item>
                  </Group>
                </Section>
                <Section title="v1.5.11 — September 1, 2026">
                  <Group label="Microsite Testimonials">
                    <Item>Spotlight transition rebuilt as a true cross-slide -- old and new testimonial now slide together fully off and on screen instead of jump-cutting</Item>
                    <Item>Ticker now paces its scroll speed to the actual content, and pauses on hover so it can be read</Item>
                    <Item>Fixed incomplete testimonials (started but never finished) rendering publicly as an empty quote and blank name</Item>
                    <Item>Added a Cancel button to the testimonial editor -- a new entry no longer gets stuck open with no way out, and drops automatically on Save if left incomplete</Item>
                    <Item>Spotlight's prev/next buttons are now padded circular controls that no longer shift position as testimonial length changes</Item>
                    <Item>Fixed the Stack and Paired layouts stretching a lone last-row card instead of keeping it centered at its normal size</Item>
                    <Item>Fixed the Testimonials section header sitting misaligned relative to the content below it</Item>
                  </Group>
                  <Group label="Microsite Editor">
                    <Item>The gallery image picker now loads thumbnails in parallel instead of one at a time -- noticeably faster</Item>
                  </Group>
                  <Group label="Microsite Layout">
                    <Item>Normalized section max-width across layout containers to a single 1180px, fixing content that felt cramped on wider screens</Item>
                  </Group>
                </Section>
                <Section title="v1.5.10 — August 31, 2026">
                  <Group label="Microsite favicon">
                    <Item>Upload a custom favicon for your microsite -- shown in the browser tab when clients visit your custom domain, instead of always showing the FinalVault icon</Item>
                  </Group>
                  <Group label="All-sessions booking link">
                    <Item>A single copyable link that aggregates every one of your active Signup Pages -- share one link instead of a separate one per event</Item>
                    <Item>Goes straight to the booking page when only one session is open, or shows a chooser listing each one with its dates when more than one is</Item>
                  </Group>
                </Section>
                <Section title="v1.5.9 — August 31, 2026">
                  <Group label="FinalVault Microsite">
                    <Item>A full one-page website for your studio, live at your custom domain -- Hero, About, Gallery, Pricing, Testimonials, and Contact, each with multiple layouts to choose from</Item>
                    <Item>Seven built-in themes plus a custom accent color picker, with automatic contrast handling</Item>
                    <Item>Live preview while you edit, on both desktop and mobile</Item>
                    <Item>Turn any section on or off -- its editing fields hide too, so it's always clear what's actually live</Item>
                    <Item>Editing from a phone now has its own dedicated navigation, replacing a desktop-only layout that didn't fit a narrow screen</Item>
                  </Group>
                  <Group label="Social share previews">
                    <Item>Sharing your microsite link now shows a real preview card with your studio name, description, and hero photo</Item>
                  </Group>
                  <Group label="Account page">
                    <Item>Custom Domain and Website sections reorganized for clarity, with consistent status indicators</Item>
                  </Group>
                </Section>
                <Section title="v1.5.8 — August 23, 2026">
                  <Group label="Web-size ZIP downloads for large galleries">
                    <Item>Web-size downloads for large galleries now process in the background too, just like full-resolution downloads already do -- you'll get an email when it's ready</Item>
                    <Item>Requesting the same set of photos again reuses an already-prepared download instead of rebuilding it, so it's ready almost instantly</Item>
                  </Group>
                  <Group label="Questionnaire redirects">
                    <Item>Send people somewhere after they submit a questionnaire -- your Instagram, a review link, or anywhere else you choose -- with an optional auto-redirect</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed a progress indicator that could appear frozen during large-gallery downloads</Item>
                  </Group>
                </Section>
                <Section title="v1.5.7 — August 23, 2026">
                  <Group label="Large gallery downloads">
                    <Item>Full-resolution ZIP downloads for large galleries now process in the background -- you'll get an email when it's ready, instead of waiting on the page</Item>
                    <Item>Smaller galleries keep the same instant download as before</Item>
                  </Group>
                </Section>
                <Section title="v1.5.6 — August 21, 2026">
                  <Group label="Custom domains">
                    <Item>Point your own domain at client-facing links instead of the default FinalVault domain -- covers gallery, booking, client portal, and questionnaire links, in the app and in emails</Item>
                    <Item>Guided setup with registrar-specific instructions for GoDaddy and Squarespace, plus automatic status checking while DNS propagates</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed an invalid email at a gallery's entry screen showing a dead-end message with no way to try again</Item>
                    <Item>Fixed push notifications not working in some cases due to a service worker registration issue</Item>
                  </Group>
                </Section>
                <Section title="v1.5.5 — August 19, 2026">
                  <Group label="Sign-Ups">
                    <Item>Detail modal redesigned around two tabs -- Booking Slots and Session Settings -- instead of one long page</Item>
                    <Item>Cross-day search finds a booking by name/email across every day at once</Item>
                    <Item>Slot generator collapsed behind a link instead of always showing</Item>
                    <Item>Questionnaires assignable to a shoot type at creation time</Item>
                    <Item>Per-shoot-type price and deposit, shown on the public booking page and carried into the session automatically</Item>
                  </Group>
                  <Group label="Galleries">
                    <Item>Tags assignable at gallery creation, not just afterward</Item>
                    <Item>Quick Edit reachable from the detail page and the dashboard card's ⋮ menu</Item>
                    <Item>Per-folder sort persistence</Item>
                    <Item>Set tabs always show, even with just one set</Item>
                    <Item>Activity notifications are now clickable, taking you to the relevant gallery</Item>
                  </Group>
                  <Group label="Mobile">
                    <Item>Every ⋮ menu across the app now opens as a bottom sheet instead of a dropdown that could run off-screen</Item>
                    <Item>"Delete X" actions confirm in the same sheet, including folder deletion showing real counts of what would be removed</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed single-image web-size downloads intermittently failing on large originals</Item>
                    <Item>Fixed a client's favorites splitting across identities when revisiting from a different device</Item>
                    <Item>Fixed newly uploaded images occasionally sorting in the wrong order</Item>
                    <Item>Fixed the Getting Started checklist appearing on a genuine data-load error</Item>
                    <Item>Fixed the client avatar dropdown getting clipped on shorter cards; added copy buttons to contact fields</Item>
                  </Group>
                </Section>
                <Section title="v1.5.4 — July 28, 2026">
                  <Group label="Live Status page">
                    <Item>Day-timeline view alongside the existing list -- hour-scale layout, real gaps between shoots, a red now-line. Toggle between List and Timeline any time</Item>
                    <Item>Reschedule an existing booking -- move it to a different open slot (even a different shoot type) or set a custom time. Won't offer or accept a conflicting time; can email the client an updated confirmation</Item>
                    <Item>Slot times now show as a full range everywhere, not just a start time</Item>
                    <Item>Open slots that could never actually be claimed (they'd overlap another booking) no longer show up here</Item>
                  </Group>
                  <Group label="Notifications">
                    <Item>New bell entry for signup slot claims, alongside gallery activity and pending contracts</Item>
                    <Item>Push notifications now cover contract-signed and questionnaire-response events too, each configurable separately</Item>
                  </Group>
                  <Group label="Sessions">
                    <Item>Sessions, Clients, and Contract/Session detail pages now update live instead of needing a manual reload</Item>
                    <Item>Session cards and rows now show the actual booked time, not just the date</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed gallery cover images and the account avatar failing to load, caused by a stray outdated copy of the R2 Worker getting deployed by mistake</Item>
                  </Group>
                </Section>
                <Section title="v1.5.3 — July 24, 2026">
                  <Group label="Live Status page">
                    <Item>Real push notifications for slot claims -- works even with the app closed, not just the tab open. Enable per-device from Account → Notifications</Item>
                    <Item>A short chime now plays alongside the existing vibration, closing the gap on iOS where vibration is blocked</Item>
                  </Group>
                  <Group label="Account">
                    <Item>New Maintenance tab (admins for now) to backfill the web-size JPEG for images that predate automatic generation at upload</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed web-size ZIP downloads failing outright when a gallery had hi-res downloads disabled</Item>
                    <Item>Fixed large ZIP downloads silently dropping images partway through by hitting the download rate limit with no backoff</Item>
                    <Item>Fixed a CORS preflight caching gap that was roughly doubling network requests on any download flow</Item>
                  </Group>
                </Section>
                <Section title="v1.5.2 — July 23, 2026">
                  <Group label="Live Status page">
                    <Item>New "Happening now" card showing the current or next session, with a countdown</Item>
                    <Item>Register a walk-up client directly from an open slot -- creates a real booking, same as the public page</Item>
                    <Item>Mark a claimed slot as no-show to free it back up, without losing the client or session</Item>
                    <Item>Private per-slot notes, search by name/email, and a Booked-only filter</Item>
                    <Item>Quick call/text/email actions, and a tappable manual refresh</Item>
                  </Group>
                  <Group label="Contracts & Questionnaires">
                    <Item>Session Detail now shows who a contract or questionnaire was last sent to, and when</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed contract Preview not showing your edits after switching back from Edit</Item>
                    <Item>Fixed the folder ⋮ menu clipping on mobile, and a long modal title overflowing instead of truncating</Item>
                    <Item>Fixed "Mark Paid in Full" showing with no financials set, and a linked client not refreshing after Edit Session</Item>
                    <Item>Fixed several cramped mobile layouts across Client Portal, Account, and Gallery Templates</Item>
                  </Group>
                </Section>
                <Section title="v1.5.1 — July 21, 2026">
                  <Group label="Bug Fixes">
                    <Item>Fixed Sign-ups (and Dashboard's grid Display control) being completely unreachable on mobile -- both now live inside the mobile Filters & sort sheet</Item>
                    <Item>Fixed those same controls stretching and wrapping awkwardly once moved into that sheet</Item>
                    <Item>Fixed several cramped/truncated layouts inside the Signup Page detail modal on mobile</Item>
                  </Group>
                  <Group label="UI Polish">
                    <Item>Dashboard's grid size is now a direct Small/Default toggle on mobile, matching Sessions' view toggle</Item>
                  </Group>
                </Section>
                <Section title="v1.5.0 — July 21, 2026">
                  <Group label="Session Signup Pages">
                    <Item>New "Sign-ups" workspace on the Sessions page -- create public booking pages per event, with venue, timezone, shoot types, and time slots</Item>
                    <Item>Public booking page with day-grouped, venue-local-time slots; database-enforced double-booking prevention across overlapping shoot types</Item>
                    <Item>Booking auto-creates (or matches) the client and a real session -- no separate approval step -- and can auto-assign linked questionnaires</Item>
                    <Item>Client confirmation + photographer notification emails, both with a calendar link and .ics attachment; per-page custom note fields</Item>
                    <Item>Live status page for checking bookings on your phone, with real-time updates and a claimed/open progress view</Item>
                    <Item>Slot generator supports single-day or multi-day ranges, plus manual single-slot add and a clear-all-open-slots action</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed a crash selecting a venue address on a signup page</Item>
                    <Item>Fixed slot times using the browser's timezone instead of the venue's</Item>
                    <Item>Fixed incorrect times on the "Add to Google Calendar" link and .ics file</Item>
                    <Item>Fixed a Gmail inline-preview error and an email crash on venue addresses with commas</Item>
                    <Item>Fixed the booking page showing slots already blocked by an overlapping claim</Item>
                    <Item>Removed a stale duplicate database function left from an earlier update</Item>
                  </Group>
                  <Group label="UI Polish">
                    <Item>Redesigned Sign-ups overview cards, the booking page flow, and the live status page</Item>
                  </Group>
                </Section>
                <Section title="v1.4.5 — July 19, 2026">
                  <Group label="Client Avatars">
                    <Item>New "Choose from gallery" option -- pick a client's avatar straight from one of their linked galleries instead of only uploading a file</Item>
                    <Item>Same Upload photo / Choose from gallery menu now used consistently on both the client page and Edit Client modal</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed expired galleries showing "Active" and a broken cover image on the Client page</Item>
                  </Group>
                  <Group label="UI Polish">
                    <Item>Desktop sidebar nav order now matches mobile (Bookmarked moved after Sessions)</Item>
                    <Item>Fixed mobile "+" button color and Activity page pills wrapping on narrow phones</Item>
                  </Group>
                </Section>
                <Section title="v1.4.4 — July 19, 2026">
                  <Group label="Client Portal Password Protection">
                    <Item>Clients can now have an optional password protecting their entire portal</Item>
                    <Item>Escalating lockout after repeated wrong attempts, with a manual reset option</Item>
                    <Item>Regenerating a gallery's password now also revokes previously-unlocked access to it</Item>
                  </Group>
                  <Group label="Gallery Access Info">
                    <Item>Clients can now see a gallery's password/PIN directly in their portal, with one-click copy</Item>
                    <Item>Gallery links from the portal now open in a new tab</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed the gallery "remembered password" flag resetting when opened in a new tab</Item>
                  </Group>
                </Section>
                <Section title="v1.4.3 — July 18, 2026">
                  <Group label="UI Polish">
                    <Item>Primary buttons now use the app's actual brand purple instead of near-black</Item>
                    <Item>Fixed cramped mobile layout on the client page's Portal link and Galleries cards</Item>
                    <Item>Client page's mobile header now uses the same breadcrumb used everywhere else</Item>
                    <Item>Linked Clients rows now show an avatar, email, and link to the client's page</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed a gallery's tag suggestion list sometimes not updating right after a tag was assigned</Item>
                  </Group>
                </Section>
                <Section title="v1.4.2 — July 17, 2026">
                  <Group label="Unified Filters &amp; Sort">
                    <Item>Galleries, Clients, and Sessions now share one "Filters &amp; sort" pattern instead of each page having its own</Item>
                    <Item>New "Small" grid size on Galleries (up to 6 per row)</Item>
                    <Item>Gallery Sort By and Grid Size now persist across sessions</Item>
                    <Item>Clients: added Sort By (Name, Recently added)</Item>
                    <Item>Sessions: added Type and Payment status filters, plus Sort By</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed Clients' tag filter only allowing one tag on desktop while mobile allowed multiple</Item>
                    <Item>Fixed the Filters &amp; sort panel occasionally rendering off-page</Item>
                    <Item>Fixed the panel closing itself when scrolling its own contents</Item>
                    <Item>Fixed clicking a tag closing the whole panel instead of selecting it</Item>
                    <Item>Fixed search/filters/create button appearing to pop in after page load</Item>
                  </Group>
                </Section>
                <Section title="v1.4.1 — July 17, 2026">
                  <Group label="Multi-Client Galleries">
                    <Item>A gallery can now be linked to more than one client, each with full portal access</Item>
                    <Item>Manage a gallery's linked clients from Gallery Settings</Item>
                    <Item>Unlink a gallery from a client directly from the client's page</Item>
                  </Group>
                  <Group label="Folders &amp; Attach Gallery">
                    <Item>Folders can now be moved (with their contents) into another folder</Item>
                    <Item>Attach Gallery now supports selecting multiple galleries at once, with search</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed folder cover images showing stale after being replaced</Item>
                    <Item>Fixed deleting a folder navigating back to root instead of staying in place</Item>
                    <Item>Fixed a gallery's linked client getting cleared on unrelated settings saves</Item>
                    <Item>Fixed new galleries not generating a PIN/password when required by a template</Item>
                    <Item>Fixed the in-app Build date always showing today instead of the actual build date</Item>
                  </Group>
                </Section>
                <Section title="v1.4.0 — June 29, 2026">
                  <Group label="Client Portal">
                    <Item>Every client now gets one durable link showing all their galleries, contracts, and outstanding questionnaires</Item>
                    <Item>Generate or regenerate a client's portal link from their Client page</Item>
                    <Item>Galleries linked directly and via session are combined and de-duplicated, grouped by session</Item>
                    <Item>"New" badge on unviewed galleries, search/sort/filter for clients with many galleries</Item>
                    <Item>Contracts grouped into Needs your signature / Awaiting your photographer / Signed, with a detail page and PDF download for signed contracts</Item>
                    <Item>Questionnaires show only while outstanding, and disappear once submitted</Item>
                    <Item>"Link to existing client" suggestion on walk-up submissions matching an existing client's email</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed "Create client record" on session submissions silently failing to persist the link to the database</Item>
                  </Group>
                  <Group label="Security">
                    <Item>Scoped, authenticated PDF download for signed contracts -- a client can only download their own</Item>
                  </Group>
                </Section>
                <Section title="v1.3.10 — June 28, 2026">
                  <Group label="Client Comments">
                    <Item>Photographers can now reply to client comments from the Activity feed</Item>
                    <Item>Clients now only see their own comments and the photographer's replies, not other clients' comments</Item>
                  </Group>
                  <Group label="Security">
                    <Item>General security hardening across client-facing data access</Item>
                  </Group>
                </Section>
                <Section title="v1.3.9 — June 26, 2026">
                  <Group label="Navigation &amp; Breadcrumbs">
                    <Item>Gallery breadcrumbs now correctly show the full folder path on Detail, Settings, and Activity pages</Item>
                    <Item>Long breadcrumb trails collapse with an ellipsis instead of wrapping and clipping</Item>
                    <Item>Back/Forward now walks folder navigation one level at a time instead of jumping to the dashboard root</Item>
                    <Item>Mobile gallery back button now returns to the actual previous page instead of always going to root</Item>
                    <Item>Fixed scroll position carrying over between pages on mobile</Item>
                  </Group>
                  <Group label="Clients">
                    <Item>Added "Attach Gallery" button on Client Detail to link an existing gallery without going through Gallery Settings</Item>
                    <Item>Client picker now shows uploaded client photos, with readable colored initials as a fallback</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Folder thumbnail grids now show all 4 cover images instead of only 3</Item>
                    <Item>Fixed daily activity digest and expiry reminder emails failing to send</Item>
                  </Group>
                </Section>
                <Section title="v1.3.8 — June 24, 2026">
                  <Group label="Bug Fixes">
                    <Item>Fixed high-resolution ZIP downloads failing on large galleries</Item>
                    <Item>High-resolution download progress now shows real progress instead of a static message</Item>
                  </Group>
                </Section>
                <Section title="v1.3.7 — June 20, 2026">
                  <Group label="New Features">
                    <Item>Sessions can now be linked to multiple galleries instead of just one</Item>
                    <Item>Creating a client from a submission now shows an editable review step before saving</Item>
                    <Item>Added a copy button next to submitted emails in the Sessions submissions list</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Create client record now reliably pulls name and email from the submission's structured fields</Item>
                    <Item>Removed a hardcoded greeting from gallery emails — client_name remains available as a template variable</Item>
                    <Item>Fixed a runtime error when selecting an email template</Item>
                    <Item>Fixed invalid markup and a small tap target in the submissions list</Item>
                  </Group>
                </Section>
                <Section title="v1.3.6 — June 17, 2026">
                  <Group label="Bug Fixes">
                    <Item>Custom-uploaded gallery covers now show correctly on the Dashboard and in folder thumbnails</Item>
                    <Item>Inserting a variable in Email and Contract templates now respects cursor position</Item>
                    <Item>Markdown formatting now renders correctly in sent gallery emails</Item>
                    <Item>Gallery emails to more than 5 recipients no longer silently fail past the 5th send</Item>
                    <Item>Insert template dropdown no longer gets clipped in the email composer</Item>
                  </Group>
                </Section>
                <Section title="v1.3.5 — June 16, 2026">
                  <Group label="Bug Fixes">
                    <Item>Bookmark state now stays in sync when switching between gallery sets</Item>
                    <Item>Bookmarked page now shows the current version of an image after re-watermarking</Item>
                  </Group>
                </Section>
                <Section title="v1.3.4 — June 16, 2026">
                  <Group label="New Features">
                    <Item>Submissions can now be deleted directly from the Session Detail submissions list</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Fixed address autocomplete not working in production due to a missing environment variable</Item>
                  </Group>
                </Section>
                <Section title="v1.3.3 — June 16, 2026">
                  <Group label="Bug Fixes">
                    <Item>Client Favorites detail panel no longer renders duplicate mobile and desktop versions at once</Item>
                    <Item>Desktop favorites panel now closes correctly on backdrop click</Item>
                  </Group>
                </Section>
                <Section title="v1.3.2 — June 16, 2026">
                  <Group label="Bug Fixes">
                    <Item>Sessions now correctly filter by client — previously showed all sessions on every client detail page</Item>
                    <Item>Gallery linking added to Session Detail — link or unlink a gallery from the Overview section</Item>
                    <Item>Contract event_date variable now falls back to session date when no gallery is linked</Item>
                    <Item>Contract photographer email, phone, address, and governing state variables now resolve correctly</Item>
                    <Item>Removed duplicate client row from Session Detail Overview</Item>
                  </Group>
                </Section>
                <Section title="v1.3.1 — June 16, 2026">
                  <Group label="Studio Logo">
                    <Item>Upload a studio logo under Account — PNG, JPG, WebP, or SVG (SVGs auto-converted to PNG)</Item>
                    <Item>Logo shown on the client gallery gate screen and questionnaire submission form</Item>
                    <Item>Logo shown in gallery and questionnaire emails, falls back to business name if not set</Item>
                  </Group>
                  <Group label="Bug Fixes">
                    <Item>Submissions search now matches against submitter email and credit handle</Item>
                    <Item>SubmitForm footer now shows FinalVault logo mark</Item>
                  </Group>
                </Section>
                <Section title="v1.3.0 — June 16, 2026">
                  <Group label="Sessions">
                    <Item>New Sessions section — create and manage photography sessions with Private and Walk-up modes</Item>
                    <Item>Kanban board view with drag-to-update status, plus list view</Item>
                    <Item>Financial tracking per session — fee, retainer, balance due, payment status</Item>
                    <Item>Session detail page with status pills, client link, and financials</Item>
                    <Item>Sessions card on Client Detail</Item>
                  </Group>
                  <Group label="Questionnaires">
                    <Item>Questionnaire template builder in Account → Templates</Item>
                    <Item>Attach questionnaires to sessions and send per-questionnaire links</Item>
                    <Item>Walk-up public submission form at /submit/:token</Item>
                    <Item>Submissions viewer with CSV export and Create Client action</Item>
                  </Group>
                  <Group label="Contracts">
                    <Item>Contracts now live exclusively under Sessions</Item>
                    <Item>New session variables: session name, date, time, location, fee, and balance</Item>
                  </Group>
                  <Group label="Mobile UX">
                    <Item>New/Edit Session and New/Edit Client modals use slide-up sheet on mobile</Item>
                    <Item>ClientPicker searchable combobox in New Session and Edit Session</Item>
                    <Item>Questionnaires consolidated under Account → Templates tab</Item>
                  </Group>
                </Section>
                <Section title="v1.2.0 — June 12, 2026">
                  <Group label="Client CRM">
                    <Item>New Clients section — create and manage client records with contact info, avatars, tags, and pronouns</Item>
                    <Item>Client detail page with linked galleries, contracts, and notes</Item>
                    <Item>Google Places address autocomplete in client modals</Item>
                    <Item>Tag management — chip+typeahead input with autocomplete from existing tags</Item>
                    <Item>Pronouns field shown inline next to client name throughout the app</Item>
                  </Group>
                  <Group label="Contract management">
                    <Item>Send contracts to clients from Client Detail with gallery picker, template picker, and preview step</Item>
                    <Item>Client signs with typed digital signature — legally binding under US ESIGN/UETA</Item>
                    <Item>Three default templates: General Photography Services Agreement, Print Release, Photo Licensing Agreement</Item>
                    <Item>New contract variables for business info, client address, fees, and cancellation policy</Item>
                  </Group>
                  <Group label="Account — Business Information">
                    <Item>New business info fields in Profile: email, phone, address, and governing state</Item>
                    <Item>Business info auto-fills contract variables when sending contracts</Item>
                  </Group>
                </Section>
                <Section title="v1.1.6 — June 6, 2026">
                  <Group label="Dashboard sort &amp; display">
                    <Item>Sort galleries by Created, Event Date, Last Updated, or Name</Item>
                    <Item>Toggle between Default and Large grid sizes on desktop</Item>
                  </Group>
                  <Group label="Filter improvements">
                    <Item>All filters flatten folder structure — shows matching galleries across all folders</Item>
                    <Item>Mobile filter sheet redesigned with drill-down sub-screens</Item>
                    <Item>Mobile header buttons are now icon-only with larger tap targets</Item>
                  </Group>
                  <Group label="Bottom sheets">
                    <Item>All mobile bottom sheets now share a single consistent component</Item>
                    <Item>Swipe-down-to-close and background scroll lock on every sheet</Item>
                  </Group>
                </Section>
                <Section title="v1.1.5 — June 5, 2026">
                  <Group label="Gallery Category Tags">
                    <Item>Create a tag library with custom colors via Account → Tags</Item>
                    <Item>Assign tags to galleries from Settings → General with autocomplete and inline creation</Item>
                    <Item>Dashboard search now matches tag names</Item>
                    <Item>New Tags filter pill — multi-select, AND logic, flattens folders</Item>
                  </Group>
                </Section>
                <Section title="v1.1.4 — June 5, 2026">
                  <Group label="Bug Fixes">
                    <Item>Fixed activity digest emails not sending — Edge Functions redeployed with new Supabase key format</Item>
                    <Item>Fixed folder cover upload failing with 403 error</Item>
                    <Item>RAW camera files now rejected at upload with clear error modal</Item>
                    <Item>Fixed overscroll-behavior blocking vertical scroll throughout the app</Item>
                  </Group>
                </Section>
                <Section title="v1.1.3 — June 4, 2026">
                  <Group label="Gallery Guide">
                    <Item>First-time clients see an onboarding modal explaining key gallery features</Item>
                    <Item>Steps adjust dynamically — only enabled features appear</Item>
                    <Item>Download step adapts to web size, high-res, or both</Item>
                    <Item>Toggle per gallery in Settings → Sharing</Item>
                  </Group>
                </Section>
                <Section title="v1.1.2 — June 4, 2026">
                  <Group label="iOS Safari Fix">
                    <Item>Fixed iOS Safari auto-zooming the page by 6.67%, causing UI elements to be cut off and the background to shift when swiping</Item>
                  </Group>
                </Section>
                <Section title="v1.1.1 — June 4, 2026">
                  <Group label="Folder Cover Photos">
                    <Item>Set a custom cover image for any folder via the ⋮ menu</Item>
                    <Item>Full focal point picker — control how the image crops in the folder card</Item>
                    <Item>Select from gallery images or upload a custom image</Item>
                  </Group>
                  <Group label="Faster Downloads">
                    <Item>Web size JEPGs generated at upload — no more worker memory errors on large images</Item>
                    <Item>Downloads serve pre-generated files directly — zero processing</Item>
                  </Group>
                  <Group label="Mobile Fixes">
                    <Item>Fixed horizontal scroll caused by set tabs overflowing viewport</Item>
                    <Item>iOS browser chrome no longer causes layout shifts</Item>
                    <Item>iOS share sheet no longer re-prompts after cancelling download</Item>
                    <Item>Swipe down to close mobile action sheet fixed</Item>
                  </Group>
                </Section>
                <Section title="v1.1.0 — June 3, 2026">
                  <Group label="Gallery Folders">
                    <Item>Organize galleries into nested folders with drag-and-drop</Item>
                    <Item>Rename, delete, and move folders via ⋮ menu</Item>
                    <Item>Navigable Move to Folder picker (Finder-style, no flat list)</Item>
                    <Item>Full breadcrumb trail with working back-navigation through folder hierarchy</Item>
                    <Item>Delete folder with contents shows exact subfolder and gallery counts</Item>
                  </Group>
                  <Group label="Client Favorites — Photographer View">
                    <Item>Activity page shows which clients favorited which images</Item>
                    <Item>Client cards with image thumbnails, timestamps, and lightbox</Item>
                  </Group>
                  <Group label="Improvements">
                    <Item>Comment button now available inside the image lightbox</Item>
                    <Item>iOS downloads use native share sheet (save to Photos)</Item>
                    <Item>Image card ⋮ menu always visible on mobile</Item>
                    <Item>Large batch uploads no longer rate-limited</Item>
                    <Item>Folder cards show creation date</Item>
                  </Group>
                </Section>
                <Section title="v1.0.0 — May 31, 2026">
                  <Item>Initial release — gallery management, client delivery, favorites, comments, downloads, watermarks, activity feed, admin panel</Item>
                </Section>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{title}</p>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

function Group({ label, children }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>{label}</p>
      <ul className="space-y-0.5 pl-3">{children}</ul>
    </div>
  )
}

function Item({ children }) {
  return (
    <li className="text-xs flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
      <span style={{ color: 'var(--ink-accent, #6366f1)', flexShrink: 0 }}>·</span>
      {children}
    </li>
  )
}
