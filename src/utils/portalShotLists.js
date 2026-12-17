// Shot lists in the client portal (v1.7.0 step 9, sql/143).

// How many of the client's shot lists they haven't joined yet; the
// sidebar's Shot lists dot shows while this is above 0.
export function pendingShotListCount(data) {
  return (data?.shot_lists || []).filter(l => !l.joined).length
}

// The client page, with the join form filled in from the client record
// (ShotListPage reads ?n= and ?e=; the person can still change them).
export function portalShotListUrl(list, client) {
  const params = new URLSearchParams()
  const name = [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim()
  if (name) params.set('n', name)
  if (client?.email) params.set('e', client.email.trim())
  const q = params.toString()
  return `/poses/${encodeURIComponent(list.share_token)}${q ? `?${q}` : ''}`
}
