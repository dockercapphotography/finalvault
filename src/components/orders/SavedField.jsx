import { useState } from 'react'
import { fieldStyle } from '../tools/controls.jsx'

// Saves when you leave the field or press Enter; a wrong one goes back.
//   check    : turns the text into the value to save, or null to go back
//   onTyping : gets the text while typing, for the preview (null when done)
export default function SavedField({ value, onSave, check, onTyping, style, ...rest }) {
  const [v, setV] = useState(value)
  const [from, setFrom] = useState(value)
  if (from !== value) { setFrom(value); setV(value) }
  const done = () => {
    const t = check ? check(v) : v.trim()
    if (t === null || t === '' || String(t) === value) setV(value)
    else onSave(t)
    onTyping?.(null)
  }
  return <input {...rest} value={v} onChange={e => { setV(e.target.value); onTyping?.(e.target.value) }} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ ...fieldStyle, ...style }} />
}
