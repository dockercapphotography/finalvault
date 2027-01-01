import { useEffect, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { IconButton } from '../tools/controls.jsx'

// How the link with Lightroom is doing, and what the numbers mean. Normally
// closed; the button at the top of the page opens it.

const sec = n => (n == null ? 'Not yet' : `${n < 10 ? n.toFixed(1) : Math.round(n)} sec`)
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

function Line({ title, value, children, tone }) {
  return (
    <div className="py-3" style={{ borderBottom: '1px solid var(--border)' }}>
      <div className="flex items-baseline justify-between gap-3 text-sm font-semibold" style={{ color: 'var(--text)' }}><span>{title}</span><span className="text-right" style={{ color: tone }}>{value}</span></div>
      <p className="text-sm" style={{ margin: '2px 0 0', color: 'var(--text-secondary)' }}>{children}</p>
    </div>
  )
}

export default function PickCheck({ pick, onFix, onClose }) {
  const [, tick] = useState(0)
  const [copied, setCopied] = useState(false)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t) }, [])
  const { numbers, problems, waiting, photos, silent } = pick
  const ago = Math.max(0, Math.round(Date.now() / 1000 - (pick.heard() || 0))) // eslint-disable-line react-hooks/purity
  const change = numbers.change && (sec(numbers.change[0]) === sec(numbers.change[1]) ? sec(numbers.change[0]) : `${Math.round(numbers.change[0])} to ${sec(numbers.change[1])}`)
  const flags = photos.filter(p => p.flag).length
  const text = () => [
    `Lightroom: ${silent ? 'not sending' : 'connected'}`, `Photos: ${photos.length}`, `New photo after: ${sec(numbers.quick)}`, `Full copy after: ${sec(numbers.copy)}`,
    `Change after: ${change || 'not yet'}`, `Waiting: ${waiting.length}`, `Flags: ${flags}`, `Problems: ${problems.length ? '' : 'none'}`,
    ...problems.map(p => `- ${p.title}. ${p.text}`), ...photos.filter(p => p.error).map(p => `- ${p.name}: ${p.error}`), navigator.userAgent,
  ].join('\n')
  return (
    <div className="flex flex-col h-full" data-testid="pick-check">
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-3">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Lightroom check</h2><IconButton icon={X} label="Close" onClick={onClose} /></div>
        {problems.map(p => (
          <div key={p.id} className="rounded-xl p-3.5 mt-3 text-sm flex flex-col items-start gap-2" style={{ background: 'var(--warning-subtle)', border: '1px solid var(--warning)', color: 'var(--text)' }} data-testid="pick-problem">
            <div><b className="font-semibold">{p.title}</b><p style={{ margin: '3px 0 0', color: 'var(--text-secondary)' }}>{p.text}</p></div>
            {p.action && <Button size="sm" variant="secondary" onClick={() => onFix(p)}>{p.label}</Button>}
          </div>
        ))}
        <div className="mt-1">
          <Line title="Connection" value={silent ? 'Not sending' : 'Good'} tone={silent ? 'var(--warning)' : 'var(--success)'}>{ago < 86400 ? `Lightroom last answered ${count(ago, 'second', 'seconds')} ago.` : 'Lightroom hasn’t answered yet.'}</Line>
          <Line title="A new photo shows after" value={sec(numbers.quick)}>From the moment Lightroom has it. Its look can still change until the full copy is there.</Line>
          <Line title="The full copy is there after" value={sec(numbers.copy)}>The final look, sharp enough for the monitor.</Line>
          <Line title="A change shows after" value={change || 'Not yet'}>After you adjust a photo. The one on the monitor goes first, the others follow one by one.</Line>
          <Line title="Waiting for Lightroom" value={count(waiting.length, 'photo', 'photos')}>Goes down by itself. You get a notice if one is stuck.</Line>
          <Line title="Marks in Lightroom" value={`${count(flags, 'flag', 'flags')}, ${photos.filter(p => p.green).length} green`}>Flags are the picks. Green means the form is done.</Line>
        </div>
        <p className="text-xs py-3" style={{ margin: 0, color: 'var(--text-secondary)' }}>Times are usual ones since this page was opened.</p>
      </div>
      <div className="px-5 pb-5 pt-2">
        <Button variant="secondary" size="lg" className="w-full" onClick={() => navigator.clipboard.writeText(text()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy the details'}</Button>
      </div>
    </div>
  )
}
