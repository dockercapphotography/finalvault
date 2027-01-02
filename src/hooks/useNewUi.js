import { useEffect, useState } from 'react'

// The "New UI" switch (v1.7.0, Dec 15): shows the redesigned
// pages instead of the current ones: the Session page (layout A) and, since
// January 2027, the Clients list, a client's page, Bookmarked,
// Account and selecting photos in a gallery. Photographers can try
// them and go back while we collect what they think. Kept per
// browser in localStorage; ?layout=new / ?layout=old in the address also
// sets it. Every component using the hook follows a change straight away.
// Remove once a layout is chosen.
const KEY = 'fv-new-ui'
const EVENT = 'fv-new-ui-changed'

function read() {
  try {
    const param = new URLSearchParams(window.location.search).get('layout')
    if (param === 'new' || param === 'old') localStorage.setItem(KEY, param === 'new' ? '1' : '0')
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setNewUi(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT))
}

export function useNewUi() {
  const [on, setOn] = useState(read)
  useEffect(() => {
    const update = () => setOn(read())
    window.addEventListener(EVENT, update)
    window.addEventListener('storage', update)
    return () => {
      window.removeEventListener(EVENT, update)
      window.removeEventListener('storage', update)
    }
  }, [])
  return on
}
