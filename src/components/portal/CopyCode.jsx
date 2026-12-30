import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

// A gallery password, download PIN or shot-list code the client can tap to
// copy (v1.7.2). Small on purpose: it reads as text with a copy icon, not a
// button, so it does not cover the photo. `dark` is for use on top of a photo.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

export default function CopyCode({ label, value, dark = false }) {
  const [state, setState] = useState('idle') // idle | copied | failed

  async function onClick(e) {
    e.preventDefault()
    e.stopPropagation()
    const ok = await copyText(String(value))
    setState(ok ? 'copied' : 'failed')
    setTimeout(() => setState('idle'), 1500)
  }

  const colors = dark
    ? { background: 'rgba(255,255,255,.14)', color: '#fff' }
    : { background: 'var(--surface-raised)', color: 'var(--text)' }

  return (
    <button type="button" onClick={onClick} data-testid="copy-code" aria-label={`Copy ${label} ${value}`}
      className="inline-flex items-center gap-1.5"
      style={{ ...colors, border: 'none', borderRadius: 6, padding: '3px 8px', fontSize: 11, lineHeight: 1.3, cursor: 'pointer', fontFamily: 'inherit' }}>
      <span style={{ opacity: .8 }}>{label}</span>
      <span className="font-mono" style={{ fontWeight: 700, fontSize: 12 }}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Hold to copy' : value}
      </span>
      {state === 'copied' ? <Check size={12} /> : <Copy size={12} style={{ opacity: .75 }} />}
      <span aria-live="polite" className="sr-only">{state === 'copied' ? 'Copied' : ''}</span>
    </button>
  )
}
