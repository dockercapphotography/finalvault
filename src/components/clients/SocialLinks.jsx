import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import SocialIcon from '../ui/SocialIcon.jsx'
import { IconButton } from '../tools/controls.jsx'
import { linkOf, platformOf, shownName } from '../../utils/socials.js'
import { copyText } from './portal.js'

// Someone's social media: click a name to open it, or copy it for a post.
export default function SocialLinks({ list }) {
  const [copied, setCopied] = useState(null)
  const copy = (key, text) => copyText(text).then(() => { setCopied(key); setTimeout(() => setCopied(null), 2000) })
  return list.map(s => {
    const key = `${s.platform}:${s.name}`, label = platformOf(s.platform)?.label || s.platform, text = shownName(s), done = copied === key
    return (
      <div key={key} className="flex items-center gap-3 text-sm" style={{ minHeight: 40 }} data-testid="social-link">
        <a href={linkOf(s)} target="_blank" rel="noopener noreferrer" title={`${label}: ${text}`} className="flex flex-1 min-w-0 items-center gap-3 py-2.5" style={{ color: 'var(--text)', textDecoration: 'none' }}>
          <SocialIcon platform={s.platform} size={16} className="shrink-0" /><span className="sr-only">{label}</span><span className="truncate">{text}</span><ExternalLink size={13} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
        </a>
        <IconButton icon={done ? Check : Copy} iconSize={15} label={`Copy ${label}`} style={{ color: done ? 'var(--success)' : 'var(--text-muted)' }} onClick={() => copy(key, text)} />
      </div>
    )
  })
}
