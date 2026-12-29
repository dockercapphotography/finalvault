import { supabase } from '../supabaseClient.js'

// ── Live pings (v1.7.2) ──────────────────────────────────────────────────
// Realtime Broadcast carries content-free "ping" events from the database
// (sql/161): something changed, look again. The page then reads through the
// normal permission-checked calls, so no message text ever travels over
// Realtime. Topics: photographer:<id> for the studio, portal:<token> for a
// client's portal.
//
// One channel per topic, shared by everything on the page that listens to it.
// A channel is joined only while the tab is visible and left when it is
// hidden; coming back joins again and tells every listener to catch up.
// onStatus(true) means the socket is healthy: pages then check on a slow
// timer instead of every few seconds. If Realtime is down or at its limit,
// onStatus stays false and the normal polling carries on.

const topics = new Map() // topic -> { channel, pings, statuses, live }
let watching = false

function setLive(entry, live) {
  if (entry.live === live) return
  entry.live = live
  entry.statuses.forEach(fn => fn(live))
}

function join(entry, topic) {
  if (entry.channel) return
  const channel = supabase.channel(topic)
  entry.channel = channel
  channel
    .on('broadcast', { event: 'ping' }, () => entry.pings.forEach(fn => fn()))
    .subscribe(status => {
      if (entry.channel !== channel) return
      setLive(entry, status === 'SUBSCRIBED')
    })
}

function leave(entry) {
  const channel = entry.channel
  if (!channel) return
  entry.channel = null
  setLive(entry, false)
  try { supabase.removeChannel(channel) } catch { /* already gone */ }
}

function watch() {
  if (watching) return
  watching = true
  document.addEventListener('visibilitychange', () => {
    topics.forEach((entry, topic) => {
      if (document.visibilityState === 'visible') {
        join(entry, topic)
        entry.pings.forEach(fn => fn()) // catch up on anything missed while hidden
      } else {
        leave(entry)
      }
    })
  })
}

// Calls onPing for every ping on the topic. onStatus(live) is told whether the
// socket is healthy. Returns the function that stops listening.
export function subscribeTopic(topic, onPing, onStatus) {
  watch()
  let entry = topics.get(topic)
  if (!entry) {
    entry = { channel: null, pings: new Set(), statuses: new Set(), live: false }
    topics.set(topic, entry)
  }
  entry.pings.add(onPing)
  if (onStatus) {
    entry.statuses.add(onStatus)
    onStatus(entry.live)
  }
  if (document.visibilityState === 'visible') join(entry, topic)
  return () => {
    entry.pings.delete(onPing)
    if (onStatus) entry.statuses.delete(onStatus)
    if (entry.pings.size === 0) {
      leave(entry)
      topics.delete(topic)
    }
  }
}

// When the socket is healthy the pages check on this slower timer, as a safety net.
export const LIVE_POLL_MS = 45000
