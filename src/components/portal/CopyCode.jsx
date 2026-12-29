import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

// A gallery password, download PIN or shot-list code the client can tap to
// copy (v1.7.2). `dark` is for use on top of a photo.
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
    setTimeout(() => setState('idle'), 1600)
  }

  const colors = dark
    ? { background: 'rgba(255,255,255,.16)', color: '#fff', border: '1px solid rgba(255,255,255,.28)' }
    : { background: 'var(--surface-raised)', color: 'var(--text)', border: '1px solid var(--border)' }

  return (
    <button type="button" onClick={onClick} data-testid="copy-code" aria-label={`Copy ${label} ${value}`}
      className="inline-flex items-center gap-2"
      style={{ ...colors, borderRadius: 999, padding: '6px 12px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
      <span style={{ opacity: .85 }}>{label}</span>
      <span className="font-mono" style={{ fontWeight: 700, fontSize: 13 }}>{value}</span>
      {state === 'copied' ? <Check size={14} /> : <Copy size={14} style={{ opacity: .8 }} />}
      <span aria-live="polite" style={{ fontSize: 11, fontWeight: 600, minWidth: 0 }}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Press and hold to copy' : ''}
      </span>
    </button>
  )
}
